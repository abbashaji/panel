// owner_routes.ts
//
// Owner POST routes of wave B (docs/v2/api-wave-b.md): approvals, gate promote, invites, and one route each for
// publish_plan, takeover and init_blueprint, plus new-project (C-329: the New project action, one install commit).
// Returns null for every path it does not own.
// The key is in the body only, compared timing-safe to ADMIN_TOKEN, and is never stored, logged or echoed
// (exactly as POST /panel/api/proposals/publish). Errors from GitHub are never passed on.

import type { GitHubApi } from "../api.ts";
import type { EngineOptions } from "../common.ts";
import { initBlueprint, publishPlan, resolveRepo, takeoverCell } from "../engine.ts";
import { warnKey, type KvLike } from "../ext.ts";
import { createGitHubApi } from "../github.ts";
import { promoteGate } from "../gate_pending.ts";
import { DEFAULT_EXPIRY_DAYS, createInvites } from "../invites.ts";
import type { InviteStore } from "../invites.ts";
import { newProject } from "../new_project.ts";
import { approveArtifact } from "../owner_actions.ts";
import { PLAN_TARGET_RE, decidePlan } from "../plan_approval.ts";
import { engineOptions } from "../tools.ts";
import { json, readBounded, requirePanelAuth, timingSafeEqual } from "./auth.ts";
import { buildInfo } from "./build_info.ts";
import { bumpRepo } from "./hub.ts";
import { gateClientOf, ownerClientOf } from "./owner_wiring.ts";
import { clearPanelCache } from "./state.ts";
import type { PanelEnv } from "./types.ts";

const P = "/panel/api/";
const OWNED = new Set(["approvals", "gate/promote", "invites", "publish-plan", "takeover", "init-blueprint", "new-project"].map((x) => P + x));
const CELL_RE = /^C-\d{3,5}$/;

/** Injectable for tests; the defaults use the real GitHub client and call the engine directly. */
export interface OwnerDeps {
  api?: GitHubApi;
  opts?: EngineOptions;
  handlers?: Record<string, (args: any) => Promise<string>>;
  now?: () => Date;
  /** The installer behind new-project; defaults to initBlueprint. Tests pass a fake. */
  newProjectInit?: typeof initBlueprint;
}

const APPROVE_STATUS: Record<string, number> = {
  bad_request: 400,
  not_found: 404,
  blob_mismatch: 409,
  commit_refused: 409,
  not_approver: 403,
};
const PROMOTE_STATUS: Record<string, number> = { bad_request: 400, nothing_pending: 409, main_moved: 409, refused: 409 };

async function invitesRoute(env: PanelEnv, body: any): Promise<Response> {
  const kv = env.OAUTH_KV as unknown as InviteStore | undefined;
  if (!kv) return json(503, { error: "kv_unavailable" });
  const invites = createInvites(kv);
  try {
    if (body.action === "list") return json(200, { ok: true, invites: await invites.listInvites() });
    if (body.action === "create") {
      const repos = Array.isArray(body.repos) ? body.repos.filter((r: unknown): r is string => typeof r === "string") : [];
      const days = body.expires_days === undefined ? undefined : Number(body.expires_days);
      const name = String(body.name ?? "").trim();
      // The token is in this answer only: it is not stored (only its hash is) and cannot be read back.
      const token = await invites.createInvite(name, repos, days);
      return json(200, { ok: true, token, name, repos, expires_days: days ?? DEFAULT_EXPIRY_DAYS });
    }
    if (body.action === "revoke") {
      const id = typeof body.id === "string" ? body.id : "";
      if (!/^[0-9a-f]{64}$/.test(id)) return json(400, { error: "bad_id" });
      const done = await invites.revokeInvite(id);
      return done ? json(200, { ok: true }) : json(404, { ok: false, error: "not_open" });
    }
    return json(400, { error: "bad_action" });
  } catch (e) {
    const m = String((e as Error)?.message ?? e);
    return /^invalid invite/.test(m) ? json(400, { error: m }) : json(503, { error: "kv_unavailable" });
  }
}

/** The engine calls behind the three tool routes. The route's own key check is their authorization. */
function engineCalls(env: PanelEnv, api: GitHubApi, repo: string, opts: EngineOptions): Record<string, (args: any) => Promise<string>> {
  return {
    publish_plan: (a) => publishPlan(api, repo, opts, a),
    takeover: async (a) => {
      const reply = await takeoverCell(api, repo, opts, a.cell_id, a.force, { handoff: a.handoff, clear_feedback: a.clear_feedback });
      // A taken over cell loses its advisory limit warning, as with the takeover tool.
      const kv = env.OAUTH_KV as unknown as KvLike | undefined;
      if (kv && /^(?:RESUME|RELEASED) /.test(reply)) {
        try {
          await kv.delete(warnKey(repo, a.cell_id));
        } catch {
          /* advisory only */
        }
      }
      return reply;
    },
    init_blueprint: (a) => initBlueprint(api, repo, opts, a),
  };
}

/** new-project carries an idea of up to 4096 bytes plus JSON overhead, so it reads up to 16 KiB; every other route keeps readBounded. */
const NEW_PROJECT_BODY_MAX = 16 * 1024;

async function readBodyUpTo(req: Request, max: number): Promise<string | null> {
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > max) return null;
  const reader = req.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    all.set(chunk, offset);
    offset += chunk.length;
  }
  return new TextDecoder().decode(all);
}

export async function handleOwnerRoute(req: Request, env: PanelEnv, path: string, deps: OwnerDeps = {}): Promise<Response | null> {
  if (!OWNED.has(path)) return null;
  const denied = await requirePanelAuth(req, env);
  if (denied) return denied;
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, { allow: "POST" });
  const raw = path === `${P}new-project` ? await readBodyUpTo(req, NEW_PROJECT_BODY_MAX) : await readBounded(req);
  if (raw === null) return json(413, { error: "body_too_large" });
  let body: any;
  try {
    body = JSON.parse(raw);
  } catch {
    return json(400, { error: "bad_json" });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json(400, { error: "bad_body" });

  // Admin gate first: a missing or wrong key is 403 whatever else the body holds.
  const key = typeof body.admin_key === "string" ? body.admin_key : "";
  if (!env.ADMIN_TOKEN || !key || !(await timingSafeEqual(key, env.ADMIN_TOKEN))) return json(403, { error: "forbidden" });

  if (path === `${P}invites`) return invitesRoute(env, body);

  if (typeof body.repo !== "string" || !body.repo) return json(400, { error: "bad_repo" });
  const r = resolveRepo(env, body.repo);
  if ("error" in r) return json(400, { error: "bad_repo" });
  const repo = r.repo;

  // The Panel's own repo has customised files under .github/ that a kit upgrade would overwrite.
  if (path === `${P}init-blueprint` && body.upgrade === true) {
    const own = buildInfo(env).repo ?? env.DEFAULT_REPO;
    if (own && own.toLowerCase() === repo.toLowerCase()) {
      return json(200, { ok: false, result: "REFUSED: this is the Panel's own repository; a kit upgrade would overwrite its customised files under .github/." });
    }
  }

  if (!deps.api && !deps.handlers && !env.GITHUB_TOKEN) return json(503, { error: "not_configured" });

  try {
    const opts = deps.opts ?? engineOptions(env);
    if (path === `${P}approvals`) {
      const api = deps.api ?? createGitHubApi(env.GITHUB_TOKEN);
      const request = { target: body.target, blob: body.blob, verdict: body.verdict, note: typeof body.note === "string" ? body.note.split(key).join("***") : undefined, by: "owner" };
      const res =
        typeof body.target === "string" && PLAN_TARGET_RE.test(body.target)
          ? await decidePlan(api, repo, opts, request, { now: deps.now })
          : await approveArtifact(ownerClientOf(api, repo, opts.mainBranch), request, { now: deps.now });
      if (res.ok) {
        clearPanelCache();
        await bumpRepo(env, repo);
        return json(200, { ok: true, approval: res.approval, path: res.path, commit: res.commit });
      }
      const message = res.code === "commit_refused" ? "main changed during the write; reload and try again" : res.message.slice(0, 500);
      return json(APPROVE_STATUS[res.code] ?? 422, { ok: false, code: res.code, message });
    }
    if (path === `${P}gate/promote`) {
      const api = deps.api ?? createGitHubApi(env.GITHUB_TOKEN);
      const res = await promoteGate(gateClientOf(api, repo, opts.mainBranch), String(body.main_sha ?? ""));
      if (res.ok) {
        clearPanelCache();
        await bumpRepo(env, repo);
        return json(200, { ok: true, tag: res.tag, sha: res.sha });
      }
      return json(PROMOTE_STATUS[res.code] ?? 409, {
        ok: false,
        code: res.code,
        message: res.message.slice(0, 500),
        ...(res.main_sha ? { main_sha: res.main_sha } : {}),
        ...(res.instructions ? { instructions: res.instructions } : {}),
      });
    }

    // New project: same session and key gate as the routes above, no extra key. The idea text is never logged or echoed.
    if (path === `${P}new-project`) {
      const api = deps.api ?? createGitHubApi(env.GITHUB_TOKEN);
      const res = await newProject(api, { repo, idea: body.idea }, { opts, init: deps.newProjectInit });
      if (res.answer === "INVALID") return json(400, { error: "bad_idea", message: res.message });
      const result = res.message.split(key).join("***").slice(0, 2000);
      const ok = res.answer === "OK" || res.answer === "ALREADY_INITIALIZED";
      if (res.answer === "OK") {
        clearPanelCache();
        await bumpRepo(env, repo);
      }
      return json(200, { ok, result, ...(res.itemId ? { item_id: res.itemId } : {}) });
    }

    // The three tool routes call the engine directly: the key was checked above and goes no further.
    const handlers = deps.handlers ?? engineCalls(env, deps.api ?? createGitHubApi(env.GITHUB_TOKEN), repo, opts);
    let text: string;
    let okRe: RegExp;
    if (path === `${P}publish-plan`) {
      if (!Array.isArray(body.cells)) return json(400, { error: "bad_cells" });
      text = await handlers.publish_plan({ repo, cells: body.cells, message: typeof body.message === "string" ? body.message : undefined });
      okRe = /^OK\b/;
    } else if (path === `${P}takeover`) {
      if (typeof body.cell_id !== "string" || !CELL_RE.test(body.cell_id)) return json(400, { error: "bad_cell_id" });
      text = await handlers.takeover({
        repo,
        cell_id: body.cell_id,
        force: body.force === true,
        handoff: body.handoff === true,
        clear_feedback: body.clear_feedback === true,
      });
      okRe = /^(RELEASED|RESUME|CLEARED)\b/;
    } else {
      text = await handlers.init_blueprint({ repo, upgrade: body.upgrade === true });
      okRe = /^(OK|ALREADY_INITIALIZED)\b/;
    }
    const result = String(text).split(key).join("***").slice(0, 2000);
    const ok = okRe.test(result);
    if (ok) {
      clearPanelCache();
      await bumpRepo(env, repo);
    }
    return json(200, { ok, result });
  } catch {
    return json(502, { error: "upstream_error" });
  }
}
