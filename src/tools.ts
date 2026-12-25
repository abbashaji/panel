// tools.ts: MCP tool registration. Schemas and handlers for all tools live here (index.ts only wires the Worker).
// toolHandlers() returns plain text per tool so the Steward gate and repo policy are unit-testable without MCP.
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { GitHubApi } from "./api.ts";
import * as engine from "./engine.ts";
import { createGitHubApi } from "./github.ts";
import { LIMIT_WARNING_TEXT, warnKey, type KvLike } from "./ext.ts";
import { ID_RE } from "./plan.ts";
import { nextCellWait } from "./longpoll.ts";
import { canWork, grantOf } from "./auth.ts";
import { afterClaim, claimNextWork, listedRepos, reposInScope } from "./next_work.ts";
import { genesisApply, genesisStatus, genesisSubmit, isGenesisId } from "./next_work_genesis.ts";
import { PLAN_TEST_ADVICE, claimNamedPlan, clearPlanFeedback } from "./next_work_plan.ts";
import { isPlanId, planApply, planPreflightText, planStatus, planSubmit } from "./next_work_plan_write.ts";
import { NO_CLAIM_TEXT } from "./prompt.ts";
import { proposePlan } from "./propose.ts";
import { SERVER_INSTRUCTIONS } from "./protocol.ts";
import { cellSignal } from "./signal.ts";
import { cellClear, cellHelp, cellNote, cellSync, type HealOptions } from "./selfheal.ts";
import { cellFix } from "./selfheal_fix.ts";
import { claimSteward, gatherBriefing, leaseMinutesOf, noteCell, redact, releaseSteward } from "./steward.ts";
import type { ClaimOptions, ReserveKv } from "./claim.ts";
import { authorizeStewardSession, consumeStewardCode, type StewardCodeKv } from "./steward_code.ts";
import { bumpRepo } from "./panel/hub.ts";
import type { PanelEnv } from "./panel/types.ts";
import type { LedgerKv } from "./readledger.ts";

export interface Env {
  OAUTH_KV: KVNamespace;
  OAUTH_PROVIDER: any;
  MCP_AUTH_TOKEN: string;
  ADMIN_TOKEN?: string; // owner key for the panel owner routes only; no connector tool takes it
  GITHUB_TOKEN: string;
  DEFAULT_REPO?: string;
  ALLOWED_REPOS?: string;
  MAIN_BRANCH?: string;
  HISTORY_PAGES?: string;
  EXT_TOKEN?: string; // secret of the browser extension (/ext/*); unset = those endpoints answer 404
}

const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });

type ApiFactory = (token: string) => GitHubApi;

/** Wraps a handler: GITHUB_TOKEN check, repo allow-list, and every failure turned into short text. */
function makeRun(env: Env, apiFactory: ApiFactory) {
  return (fn: (api: GitHubApi, repo: string, a: any) => Promise<string>) => async (a: any): Promise<string> => {
    try {
      if (!env.GITHUB_TOKEN) return "NOT_CONFIGURED: GITHUB_TOKEN secret is not set";
      const r = engine.resolveRepo(env, a?.repo);
      if ("error" in r) return r.error;
      return await fn(apiFactory(env.GITHUB_TOKEN), r.repo, a);
    } catch (e) {
      return `ERROR: ${String((e as Error)?.message ?? e).slice(0, 400)}`;
    }
  };
}

export function engineOptions(env: Env): engine.EngineOptions {
  return {
    mainBranch: env.MAIN_BRANCH || "main",
    historyPages: Math.max(0, Number(env.HISTORY_PAGES ?? 3) || 0),
    now: () => Date.now(),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    uuid: () => crypto.randomUUID(),
  };
}

/** Per tool name: the text the tool answers. Every tool resolves the repo against the allow-list and turns failures into short text. */
export function toolHandlers(env: Env, opts: engine.EngineOptions, apiFactory: ApiFactory = createGitHubApi, props: unknown = {}): Record<string, (args: any) => Promise<string>> {
  const run = makeRun(env, apiFactory);
  const raw = {
    // next_work: identity and repositories come from the grant (props), never from a typed who. repo only narrows that scope to one.
    next_work: async (a: any) => {
      try {
        if (!env.GITHUB_TOKEN) return "NOT_CONFIGURED: GITHUB_TOKEN secret is not set";
        const grant = grantOf(props);
        if (!grant) return "NOT_AUTHORIZED: this connection carries no valid grant; connect the connector again.";
        const kv = env.OAUTH_KV as unknown as ReserveKv | undefined;
        const named = typeof a?.repo === "string" ? a.repo.trim() : "";
        if (named) {
          // Checked before any api call: a refused name reads nothing.
          const r = engine.resolveRepo(env, named);
          if ("error" in r || !canWork(grant, r.repo)) return `NOT_IN_SCOPE: ${named.replace(/\s+/g, " ").slice(0, 200)} is not a repository your connection may work on.`;
          const reply = await claimNextWork({ api: apiFactory(env.GITHUB_TOKEN), repos: [r.repo], grant, opts, kv });
          return reply.startsWith("NONE_READY") ? `${reply}\nThis answer is for ${r.repo} only. To retry, call next_work and pass repo=${r.repo} again.` : reply;
        }
        const api = apiFactory(env.GITHUB_TOKEN);
        const listed = await listedRepos(api, env, grant);
        const repos = reposInScope(env, grant, (repo) => engine.resolveRepo(env, repo), listed);
        return await claimNextWork({ api, repos, grant, opts, kv });
      } catch (e) {
        return `ERROR: ${String((e as Error)?.message ?? e).slice(0, 400)}`;
      }
    },
    // propose_plan only writes under proposals/, so it needs the grant's repo scope and no Steward session.
    propose_plan: async (a: any) => {
      try {
        if (!env.GITHUB_TOKEN) return "NOT_CONFIGURED: GITHUB_TOKEN secret is not set";
        const grant = grantOf(props);
        if (!grant) return "NOT_AUTHORIZED: this connection carries no valid grant; connect the connector again.";
        const named = typeof a?.repo === "string" ? a.repo.trim() : "";
        // Checked before any api call: a refused name reads nothing.
        const r = engine.resolveRepo(env, named);
        if ("error" in r || !canWork(grant, r.repo)) return `NOT_IN_SCOPE: ${named.replace(/\s+/g, " ").slice(0, 200)} is not a repository your connection may work on.`;
        return await proposePlan(apiFactory(env.GITHUB_TOKEN), r.repo, opts, { title: a.title, cells: a.cells });
      } catch (e) {
        return `ERROR: ${String((e as Error)?.message ?? e).slice(0, 400)}`;
      }
    },
    // next_cell stays as an alias with its arguments; its claim and resume replies carry the PROJECT block too.
    next_cell: run(async (api, r, a) => {
      const kv = env.OAUTH_KV as unknown as ReserveKv | undefined;
      const who = typeof a.who === "string" && a.who.trim() ? a.who.trim().slice(0, 40) : undefined;
      // Empty props (a connection from before invites) name nobody: next_cell then writes no holder record.
      const named = typeof props === "object" && props !== null && Object.keys(props).length > 0 ? grantOf(props)?.name : undefined;
      const claimed = (reply: string) => afterClaim(api, r, opts, kv, who ?? named, reply);
      if (typeof a.cell_id === "string" && /^W-\d{3,}$/.test(a.cell_id)) {
        // A named plan is claimed before the cell engine runs: it must work in a repository without cells.
        const holder = who ?? named;
        return claimNamedPlan({ api, repo: r, opts, kv: holder ? kv : undefined, who: holder ?? "", id: a.cell_id });
      }
      if (a.cell_id !== undefined && a.cell_id !== null) {
        // Pinned: exactly this cell or NOT_READY / RESERVED. Never falls back to another cell, never waits.
        const pinned: ClaimOptions = { ...opts, claim: { kv, who, pin: String(a.cell_id) } };
        return claimed(await engine.nextCell(api, r, pinned, "claim"));
      }
      const plain: ClaimOptions = { ...opts, claim: { kv, who } };
      return claimed(await nextCellWait(api, r, plain, a.wait_seconds ?? 0));
    }),
    ready_cells: run((api, r) => engine.nextCell(api, r, opts, "peek")),
    read_files: run((api, r, a) => engine.readFiles(api, r, opts, a, env.OAUTH_KV as unknown as LedgerKv | undefined)),
    apply_changes: run((api, r, a) => (isGenesisId(a.cell_id) ? genesisApply(api, r, opts, a) : isPlanId(a.cell_id) ? planApply(api, r, opts, a) : engine.applyChanges(api, r, opts, a))),
    submit_cell: run((api, r, a) => (isGenesisId(a.cell_id) ? genesisSubmit(api, r, opts, a) : isPlanId(a.cell_id) ? planSubmit(api, r, opts, a) : engine.submitCell(api, r, opts, a))),
    preflight: run(async (api, r, a) => (isGenesisId(a.cell_id) ? `NOT_NEEDED ${a.cell_id}: a genesis item has no acceptance commands; submit_cell validates its files.` : isPlanId(a.cell_id) ? planPreflightText(a.cell_id) : engine.preflight(api, r, opts, a.cell_id))),
    ci_result: run((api, r, a) => (isGenesisId(a.cell_id) ? genesisStatus(api, r, a.cell_id) : isPlanId(a.cell_id) ? planStatus(api, r, a.cell_id) : engine.ciResult(api, r, opts, a))),
    init_blueprint: run((api, r, a) => engine.initBlueprint(api, r, opts, a)),
    publish_plan: run(async (api, r, a) => (await authorizeStewardSession(env, api, r, sessionOf(a.steward_session), opts)) ?? engine.publishPlan(api, r, opts, a)),
    takeover: run(async (api, r, a) => {
      const denied = await authorizeStewardSession(env, api, r, sessionOf(a.steward_session), opts);
      if (denied) return denied;
      const cleared = a.clear_feedback && isPlanId(a.cell_id) ? await clearPlanFeedback(api, r, a.cell_id) : null;
      return cleared ?? engine.takeoverCell(api, r, opts, a.cell_id, !!a.force, { handoff: !!a.handoff, clear_feedback: !!a.clear_feedback });
    }),
    cell_signal: run((api, r, a) => cellSignal(api, r, opts, a)),
  };
  return withBump(env, withWarning(env, withClaimGuard(raw)));
}

// The Steward tools are not bound to one pinned cell (steward_note names a cell but never holds it): no limit warning, no flag.
const STEWARD_TOOLS = new Set(["steward_next", "steward_note", "steward_release"]);
const sessionOf = (s: unknown): string | undefined => (typeof s === "string" && /^[\w.-]{1,80}$/.test(s.trim()) ? s.trim() : undefined);
const PROBLEM_LINE = /^\d+\. (C-\d+) /gm;

/**
 * The Steward tools: steward_next, steward_note, steward_release. steward_next starts with a one-time code (steward_code.ts)
 * and later calls pass steward_session; no key is accepted. All later calls go through authorizeStewardSession (fails closed)
 * and no answer ever contains a secret. Kept apart from toolHandlers, whose
 * tool list (the 11 cell tools) is asserted exactly by test/tools.test.ts; buildServer registers both sets.
 */
export function stewardToolHandlers(env: Env, opts: engine.EngineOptions, apiFactory: ApiFactory = createGitHubApi): Record<string, (args: any) => Promise<string>> {
  const run = makeRun(env, apiFactory);
  const secretsOf = (a: any): string[] =>
    [env.ADMIN_TOKEN, env.GITHUB_TOKEN, env.MCP_AUTH_TOKEN, env.EXT_TOKEN, a?.code].filter((s): s is string => typeof s === "string" && s.length > 0);
  const sopts = { mainBranch: opts.mainBranch, now: opts.now, uuid: opts.uuid };
  const guard = (fn: (a: any) => Promise<string>) => async (a: any): Promise<string> => redact(await fn(a), secretsOf(a));
  const auth = (api: GitHubApi, r: string, a: any) => authorizeStewardSession(env, api, r, sessionOf(a?.steward_session), sopts);

  const raw = {
    steward_next: guard(run(async (api, r, a) => {
      let session = sessionOf(a.steward_session ?? a.session);
      if (typeof a.code === "string" && a.code) {
        // First call: a one-time code. It is consumed before anything else and works once.
        const kv = env.OAUTH_KV as unknown as StewardCodeKv | undefined;
        if (!kv) return "STEWARD_CODE_UNAVAILABLE: this connector has no code store; ask the owner.";
        if (!(await consumeStewardCode(kv, r, a.code))) return "STEWARD_CODE_INVALID: the code is unknown, used or expired. Ask the owner for a new one-time code.";
        session = undefined;
      } else {
        const denied = await auth(api, r, a);
        if (denied) return denied;
      }
      const claim = await claimSteward(api, r, typeof a.who === "string" ? a.who : "steward", session, sopts);
      if (claim.status === "STEWARD_BUSY" || claim.status === "STEWARD_FAILED") return claim.text;
      const lm = await leaseMinutesOf(api, r, opts.mainBranch);
      const head = claim.status === "CREATED" ? "STEWARD_STARTED" : claim.status === "ADOPTED" ? "STEWARD_RESUMED" : "STEWARD_REFRESHED";
      const briefing = await gatherBriefing(api, r, opts, {
        secrets: secretsOf(a),
        status: { state: "active", holder: claim.who, session: claim.session, minutesLeft: lm },
      });
      // What changed since the last call of this Steward: advisory, kept in KV (no KV or any KV error = no change lines).
      let changes = "";
      if (briefing.startsWith("STEWARD BRIEFING")) {
        const ids = [...briefing.matchAll(PROBLEM_LINE)].map((m) => m[1]);
        const kv = env.OAUTH_KV as unknown as { get(k: string): Promise<string | null>; put(k: string, v: string, o?: { expirationTtl: number }): Promise<void> } | undefined;
        const key = `steward-seen:${r}`;
        try {
          if (kv) {
            const prev = claim.status === "REFRESHED" ? await kv.get(key) : null;
            if (prev) {
              const before = JSON.parse(prev) as string[];
              const added = ids.filter((x) => !before.includes(x));
              const gone = before.filter((x) => !ids.includes(x));
              changes = `CHANGES since your last steward_next: new problems: ${added.join(", ") || "none"}; gone: ${gone.join(", ") || "none"}.`;
            }
            await kv.put(key, JSON.stringify(ids), { expirationTtl: 86400 });
          }
        } catch {
          changes = "";
        }
      }
      const lines = [
        `${head} session=${claim.session} repo=${r} (lease ${lm} min, renewed by every steward call)`,
        `Pass steward_session=${claim.session} on every later call (steward_note, steward_release, takeover, publish_plan, steward_next). You have no admin key and never ask for one.`,
        "ONE SHOT: work through the problems below from the first to the last, then call steward_release and stop.",
      ];
      if (changes) lines.push(changes);
      return [...lines, "", briefing].join("\n");
    })),
    steward_note: guard(run(async (api, r, a) => {
      const denied = await auth(api, r, a);
      if (denied) return denied;
      if (typeof a.cell_id !== "string" || typeof a.note !== "string") return "BAD_ARGS: steward_note needs cell_id and note";
      return noteCell(api, r, a.cell_id, redact(a.note, secretsOf(a)));
    })),
    steward_release: guard(run(async (api, r, a) => {
      const denied = await auth(api, r, a);
      if (denied) return denied;
      const session = sessionOf(a.steward_session ?? a.session);
      if (!session) return "NOT_STEWARD: pass the session you got from steward_next";
      return (await releaseSteward(api, r, session, !!a.handoff, sopts)).text;
    })),
  };
  return withBump(env, withWarning(env, raw));
}

/**
 * The self-heal tools: cell_help, cell_note, cell_sync, cell_clear, cell_fix. No admin key: the proof is cell_id + base of the live
 * lease (checked in selfheal.ts). Kept apart from toolHandlers, whose 11-tool list test/tools.test.ts asserts exactly.
 */
export function healToolHandlers(env: Env, opts: engine.EngineOptions, apiFactory: ApiFactory = createGitHubApi): Record<string, (args: any) => Promise<string>> {
  const run = makeRun(env, apiFactory);
  const hopts = (): HealOptions => ({
    ...opts,
    secrets: [env.ADMIN_TOKEN, env.GITHUB_TOKEN, env.MCP_AUTH_TOKEN, env.EXT_TOKEN].filter((s): s is string => typeof s === "string" && s.length > 0),
  });
  const raw = {
    cell_help: run((api, r, a) => cellHelp(api, r, hopts(), { cell_id: a.cell_id, base: a.base, problem: a.problem })),
    cell_note: run((api, r, a) => cellNote(api, r, hopts(), { cell_id: a.cell_id, base: a.base, text: a.note })),
    cell_sync: run((api, r, a) => cellSync(api, r, hopts(), { cell_id: a.cell_id, base: a.base })),
    cell_clear: run((api, r, a) => cellClear(api, r, hopts(), { cell_id: a.cell_id, base: a.base })),
    cell_fix: run((api, r, a) => cellFix(api, r, hopts(), { cell_id: a.cell_id, base: a.base, kind: a.kind, cells: a.cells })),
  };
  return withBump(env, withWarning(env, withClaimGuard(raw)));
}

// Tools that can change a repo: after one returns, the panel's change hub is told so open panels refetch at once.
const WRITE_TOOLS = new Set(["next_cell", "next_work", "apply_changes", "submit_cell", "cell_signal", "takeover", "publish_plan", "propose_plan", "cell_note", "cell_sync", "cell_clear", "cell_fix", "steward_next", "steward_note", "steward_release"]);
// A refusal changed nothing. A false positive only costs one panel refresh.
const REFUSED = /^(?:NONE_READY|NOT_|CONFLICT|ERROR|BAD_|MISSING_|UNKNOWN_|REJECTED)/;

/** Bump the hub after a write tool. The reply is never changed; bumpRepo never throws and gives up after its own limit. */
function withBump(env: Env, h: Record<string, (args: any) => Promise<string>>): Record<string, (args: any) => Promise<string>> {
  const out: Record<string, (args: any) => Promise<string>> = {};
  for (const [name, fn] of Object.entries(h)) {
    if (!WRITE_TOOLS.has(name)) {
      out[name] = fn;
      continue;
    }
    out[name] = async (a: any) => {
      const reply = await fn(a);
      if (!REFUSED.test(reply)) {
        const r = name === "next_work" ? claimedRepo(reply) : engine.resolveRepo(env, a?.repo);
        if (!("error" in r)) await bumpRepo(env as PanelEnv, r.repo);
      }
      return reply;
    };
  }
  return out;
}

/** next_work's repo argument is optional: the claimed repo is always the one named in its CLAIMED or RESUME line. */
function claimedRepo(reply: string): { repo: string } | { error: string } {
  const m = /^(?:CLAIMED|RESUME) [CIW]-[0-9]+ base=[A-Za-z0-9]+ repo=([^ ]+)/.exec(reply);
  return m ? { repo: m[1] } : { error: "no claim" };
}

// Tools that act on a claimed cell. Called with no cell at all, the caller holds no claim: it is sent to next_work.
// Read-only tools, owner tools (init_blueprint, publish_plan, takeover) and the Steward tools are not in this set.
const CLAIM_TOOLS = new Set(["apply_changes", "submit_cell", "preflight", "ci_result", "cell_signal", "cell_note", "cell_sync", "cell_clear", "cell_fix"]);

function withClaimGuard(h: Record<string, (args: any) => Promise<string>>): Record<string, (args: any) => Promise<string>> {
  const out: Record<string, (args: any) => Promise<string>> = {};
  for (const [name, fn] of Object.entries(h)) {
    out[name] = !CLAIM_TOOLS.has(name) ? fn : async (a: any) => (typeof a?.cell_id === "string" && a.cell_id.trim() ? fn(a) : NO_CLAIM_TEXT);
  }
  return out;
}

const NO_WARN = /^(CONFLICT|NOT_CLAIMED|CELL_DONE)/;
const WARNED_TOOLS = new Set(["apply_changes", "cell_signal", "read_files", "submit_cell", "ci_result", "preflight", "cell_help", "cell_note", "cell_sync", "cell_clear", "cell_fix"]);

/** C5: append LIMIT_WARNING_TEXT while the advisory KV flag of the cell exists; delete the flag on next_cell CLAIMED/RESUME, cell_signal release and takeover. No OAUTH_KV or any KV error = the reply is returned unchanged. */
function withWarning(env: Env, h: Record<string, (args: any) => Promise<string>>): Record<string, (args: any) => Promise<string>> {
  const out: Record<string, (args: any) => Promise<string>> = {};
  for (const [name, fn] of Object.entries(h)) {
    const bound = WARNED_TOOLS.has(name);
    if (STEWARD_TOOLS.has(name) || (!bound && name !== "next_cell" && name !== "next_work" && name !== "takeover")) {
      out[name] = fn;
      continue;
    }
    out[name] = async (a: any) => {
      const reply = await fn(a);
      const kv = env.OAUTH_KV as unknown as KvLike | undefined;
      if (!kv) return reply;
      try {
        if (name === "next_work") {
          const m = /^(?:CLAIMED|RESUME) (C-[0-9]+) base=[A-Za-z0-9]+ repo=([^ ]+)/.exec(reply);
          if (m) await kv.delete(warnKey(m[2], m[1]));
          return reply;
        }
        const r = engine.resolveRepo(env, a?.repo);
        if ("error" in r) return reply;
        if (name === "next_cell") {
          const m = /^(?:CLAIMED|RESUME) ([CW]-\d+)\b/.exec(reply);
          if (m) await kv.delete(warnKey(r.repo, m[1]));
          return reply;
        }
        const id = a?.cell_id;
        if (typeof id !== "string" || !(ID_RE.test(id) || isPlanId(id))) return reply;
        if (name === "takeover") {
          if (/^(?:RESUME|RELEASED) /.test(reply)) await kv.delete(warnKey(r.repo, id));
          return reply;
        }
        if (name === "cell_signal" && a?.kind === "release" && reply.startsWith("released ")) {
          await kv.delete(warnKey(r.repo, id));
          return reply;
        }
        if (NO_WARN.test(reply)) return reply;
        return (await kv.get(warnKey(r.repo, id))) !== null ? `${reply}\n${LIMIT_WARNING_TEXT}` : reply;
      } catch {
        return reply; // the flag is advisory: a KV failure never breaks a tool reply
      }
    };
  }
  return out;
}

export function buildServer(env: Env, apiFactory: ApiFactory = createGitHubApi, props: unknown = {}): McpServer {
  const server = new McpServer({ name: "blueprint-mcp", version: "1.0.0" }, { instructions: SERVER_INSTRUCTIONS } as any);
  const h = { ...toolHandlers(env, engineOptions(env), apiFactory, props), ...stewardToolHandlers(env, engineOptions(env), apiFactory), ...healToolHandlers(env, engineOptions(env), apiFactory) };
  const repo = z.string().optional().describe("owner/name; omit to use the default repository");

  server.registerTool("next_work", {
    description: "Always your first call: claim the next ready work item (or resume your own) across every repository you may work on. If the person named a repository, pass it as repo: then only that repository is read and worked on. Your identity and repositories come from your connection. The reply starts with CLAIMED <id> (or RESUME <id>) and carries the PROJECT block, then the item and its rules. Nothing ready: NONE_READY, stop.",
    inputSchema: { repo: z.string().optional().describe("owner/name the person named; omit to work across every repository you may work on") },
  }, async (a) => text(await h.next_work(a)));

  server.registerTool("next_cell", {
    description: "Alias of next_work, which is your first call (this alias keeps its arguments). Claim the next ready cell (or resume an abandoned one). With cell_id: claim exactly that cell, or reply NOT_READY / RESERVED (never another cell). A plan id (W-NNN) as cell_id claims that plan if it is due, also in a repository without cells, or replies NOT_READY.",
    inputSchema: { repo, wait_seconds: z.number().int().optional(), cell_id: z.string().optional(), who: z.string().optional() },
  }, async (a) => text(await h.next_cell(a)));

  server.registerTool("ready_cells", {
    description: "Read-only: list what is ready, running, blocked. Claims nothing.",
    inputSchema: { repo },
  }, async (a) => text(await h.ready_cells(a)));

  server.registerTool("read_files", {
    description: "Read files or line ranges (max 12 files, ~600 lines). Reads your cell's branch, else main. The Steward uses it too.",
    inputSchema: {
      repo,
      cell_id: z.string().optional(),
      files: z.array(z.object({ path: z.string(), start: z.number().int().optional(), end: z.number().int().optional() })),
      max_lines: z.number().int().optional(),
      full: z.boolean().optional().describe("send the whole file even if it is large"),
    },
  }, async (a) => text(await h.read_files(a)));

  server.registerTool("apply_changes", {
    description: "Commit many file changes at once to your cell branch. ops: {path,content} | {path,old,new} | {path,append} | {path,delete:true}. The Steward uses it to fix a branch it holds after takeover.",
    inputSchema: {
      repo,
      cell_id: z.string(),
      base: z.string().describe("7-char sha from your last CLAIMED/RESUME/ok"),
      message: z.string(),
      next: z.string().describe("the exact next step"),
      ops: z.array(z.object({ path: z.string(), content: z.string().optional(), old: z.string().optional(), new: z.string().optional(), append: z.string().optional(), delete: z.boolean().optional() })),
    },
  }, async (a) => text(await h.apply_changes(a)));

  server.registerTool("submit_cell", {
    description: "Open the PR for your finished cell; CI checks and merges it.",
    inputSchema: { repo, cell_id: z.string(), summary: z.string() },
  }, async (a) => text(await h.submit_cell(a)));

  server.registerTool("preflight", {
    description: "Dry-run the cell's acceptance checks in CI on your current branch; merges nothing.",
    inputSchema: { repo, cell_id: z.string() },
  }, async (a) => text(await h.preflight(a)));

  server.registerTool("ci_result", {
    description: "Result of CI for your cell (waits up to wait_seconds). Call once, never in a loop. The Steward uses it to read a failed gate.",
    inputSchema: { repo, cell_id: z.string(), wait_seconds: z.number().int().optional() },
  }, async (a) => text(await h.ci_result(a)));

  server.registerTool("init_blueprint", {
    description: "Install Blueprint into a repo that has none, or update its workflows/tools with upgrade:true. Never touches cells.",
    inputSchema: { repo, upgrade: z.boolean().optional() },
  }, async (a) => text(await h.init_blueprint(a)));

  server.registerTool("publish_plan", {
    description: "STEWARD ONLY (pass steward_session): add NEW cells (cells/C-NNN.yaml) to main, e.g. a superseding cell. Validated as a whole; existing cells are never changed.",
    inputSchema: { repo, steward_session: z.string().optional(), cells: z.array(z.object({ id: z.string(), yaml: z.string() })), message: z.string().optional() },
  }, async (a) => text(await h.publish_plan(a)));

  server.registerTool("propose_plan", {
    description: `Propose NEW cells (C-NNN) as a plan under proposals/. It only proposes: the owner publishes or rejects it in the panel. No Steward code is needed. ${PLAN_TEST_ADVICE}`,
    inputSchema: { repo: z.string().describe("owner/name"), title: z.string(), cells: z.array(z.object({ id: z.string(), yaml: z.string() })) },
  }, async (a) => text(await h.propose_plan(a)));

  server.registerTool("takeover", {
    description: "STEWARD ONLY (pass steward_session): take over a running cell whose chat died (force, handoff, clear_feedback). Cell agents never call this; expired cells come back through next_cell.",
    inputSchema: { repo, steward_session: z.string().optional(), cell_id: z.string(), force: z.boolean().optional(), handoff: z.boolean().optional(), clear_feedback: z.boolean().optional() },
  }, async (a) => text(await h.takeover(a)));

  server.registerTool("cell_signal", {
    description: "Heartbeat, release (hand the cell to another chat) or feedback for your cell.",
    inputSchema: { repo, cell_id: z.string(), base: z.string(), kind: z.enum(["heartbeat", "release", "feedback"]), text: z.string().optional(), next: z.string().optional(), know: z.string().optional().describe("release/feedback only: what you read, one line, max 800 chars") },
  }, async (a) => text(await h.cell_signal(a)));

  server.registerTool("steward_next", {
    description: "STEWARD ONLY: the first call of a chat the owner told 'you are the Steward' (every other chat starts with next_cell). The Steward chat has no admin key and never asks for one: pass the one-time code the owner gave you as code (it works once, for 10 minutes). It returns STEWARD_STARTED with a session (pass it as steward_session on every later call) plus the briefing. ONE SHOT: work through the briefing from the first problem to the last, call steward_release and stop; call steward_next again (with steward_session) only for a fresh briefing after publishing a plan. A dead Steward is resumed (STEWARD_RESUMED); a live one gives STEWARD_BUSY.",
    inputSchema: { repo, code: z.string().optional().describe("one-time code of the owner, first call only"), steward_session: z.string().optional(), who: z.string().optional(), session: z.string().optional() },
  }, async (a) => text(await h.steward_next(a)));

  server.registerTool("steward_note", {
    description: "STEWARD ONLY (pass steward_session; the Steward chat has no admin key and never asks for one): leave a short note on a cell that has a branch; the next chat that resumes it sees the note first. Only for dead, released or feedback cells, never a live one.",
    inputSchema: { repo, steward_session: z.string().optional(), cell_id: z.string(), note: z.string() },
  }, async (a) => text(await h.steward_note(a)));

  server.registerTool("steward_release", {
    description: "STEWARD ONLY (pass steward_session; the Steward chat has no admin key and never asks for one): give up the Steward role (handoff: true when a fresh chat should take over). Call it when the briefing is worked through or empty. Needs the session of steward_next.",
    inputSchema: { repo, steward_session: z.string().optional(), session: z.string().optional(), handoff: z.boolean().optional() },
  }, async (a) => text(await h.steward_release(a)));

  const cellId = z.string();
  const base = z.string().optional().describe("7-char sha of your cell branch tip from your last CLAIMED/RESUME/ok/HEALED; required");

  server.registerTool("cell_help", {
    description: "You are blocked? Call this first (no admin key needed): a short briefing with the problem class and the exact allowed steps. Read-only, free.",
    inputSchema: { repo, cell_id: cellId, base, problem: z.string().optional().describe("what failed, in a sentence or two") },
  }, async (a) => text(await h.cell_help(a)));

  server.registerTool("cell_note", {
    description: "Record a decision or assumption on your own cell (no admin key needed); it becomes binding AMENDMENTS for every chat on the cell. Costs one heal.",
    inputSchema: { repo, cell_id: cellId, base, note: z.string().describe("max 2000 chars") },
  }, async (a) => text(await h.cell_note(a)));

  server.registerTool("cell_sync", {
    description: "Merge main into your own cell branch (no admin key needed); main is never changed. Free when already up to date.",
    inputSchema: { repo, cell_id: cellId, base },
  }, async (a) => text(await h.cell_sync(a)));

  server.registerTool("cell_clear", {
    description: "Clear a feedback state you filed by mistake on your own cell (no admin key needed). Costs one heal.",
    inputSchema: { repo, cell_id: cellId, base },
  }, async (a) => text(await h.cell_clear(a)));

  server.registerTool("cell_fix", {
    description: "Publish a corrected cell (kind replace) or a small blocker cell (kind blocker) for your own cell (no admin key needed); at most 2 cells, ids are assigned for you. Costs one heal.",
    inputSchema: { repo, cell_id: cellId, base, kind: z.enum(["replace", "blocker"]), cells: z.array(z.record(z.string(), z.any())) },
  }, async (a) => text(await h.cell_fix(a)));

  return server;
}
