// next_work.ts: the next_work tool (docs/v2/design-brief.md 4.4 and 4.11).
// It schedules across the repositories of a grant with work_queue.ts, claims through the same atomic branch lock
// as next_cell, and answers with the PROJECT block. Identity and scope come from the grant; the optional repo argument can only narrow the scope.

import type { GitHubApi, Snapshot } from "./api.ts";
import { canWork, type Grant } from "./auth.ts";
import { getReservation, nextCell, type ReserveKv } from "./claim.ts";
import { branchOf, freshSnapshot, type EngineOptions, type Loaded } from "./common.ts";
import { loadConfig, type State } from "./plan.ts";
import { claimGenesisWork } from "./next_work_genesis.ts";
import { claimPlanWork } from "./next_work_plan.ts";
import { withProject } from "./project_block.ts";
import { resumeText } from "./resume.ts";
import { parseTrailers } from "./trailers.ts";
import { nextWork, type RepoState } from "./work_queue.ts";

const NL = String.fromCharCode(10);
const CLAIM_LINE = /^(?:CLAIMED|RESUME) (C-[0-9]+) /;
const MAX_REPOS = 10;
const MAX_RESERVATION_LOOKUPS = 25;
export const HOLDER_TTL_SECONDS = 86400;

type View = { state: State; plan: Loaded; snap: Snapshot };
type RepoView = { r: RepoState; view: View };

/** Who holds a cell branch. Advisory, like a reservation: written once per claim, never per request. */
export const holderKey = (repo: string, id: string): string => `holder:${repo}:${id}`;

const allowList = (env: { ALLOWED_REPOS?: string }): string[] => (env.ALLOWED_REPOS ?? "").split(/[ ,]+/).filter(Boolean);

/** The token's repositories, asked for only when a wildcard is in play; a failed listing means none. */
export async function listedRepos(api: GitHubApi, env: { ALLOWED_REPOS?: string }, grant: Grant): Promise<string[]> {
  const wildcard = grant.repos.includes("*") || allowList(env).some((x) => x.endsWith("/*"));
  if (!wildcard || !api.listRepos) return [];
  try {
    return await api.listRepos();
  } catch {
    return [];
  }
}

/** Repositories a grant may work on and this Worker may touch: its own list, the allow-list, the default and the listed ones, policy applied. */
export function reposInScope(
  env: { DEFAULT_REPO?: string; ALLOWED_REPOS?: string },
  grant: Grant,
  resolve: (repo?: string) => { repo: string } | { error: string },
  listed: string[] = [],
): string[] {
  const named = [...grant.repos, ...allowList(env)].filter((x) => !x.includes("*"));
  const wanted: (string | undefined)[] = [...named, undefined, ...listed];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const w of wanted) {
    const r = resolve(w);
    if (!("repo" in r) || !canWork(grant, r.repo)) continue;
    const key = r.repo.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r.repo);
  }
  return out.slice(0, MAX_REPOS);
}

/** After a CLAIMED or RESUME reply: remember the holder and put the PROJECT block under the first line. Other replies pass through. */
export async function afterClaim(api: GitHubApi, repo: string, opts: EngineOptions, kv: ReserveKv | undefined, who: string | undefined, reply: string): Promise<string> {
  const m = CLAIM_LINE.exec(reply);
  if (!m) return reply;
  if (kv && who) {
    try {
      await kv.put(holderKey(repo, m[1]), who, { expirationTtl: HOLDER_TTL_SECONDS });
    } catch {
      // advisory only: without a holder record a later next_work simply claims instead of resuming
    }
  }
  return withProject(api, repo, opts, reply);
}

/** The computed state of one repo, read through next_cell's own peek so both tools decide from the same numbers. */
async function loadRepo(api: GitHubApi, repo: string, opts: EngineOptions, kv: ReserveKv | undefined, who: string): Promise<RepoView | string> {
  let seen: View | null = null;
  const note = await nextCell(api, repo, { ...opts, claim: { kv, who, inspect: (v) => { seen = v; } } }, "peek");
  const view = seen as View | null;
  if (!view) return note;
  const { state, plan } = view;
  const claims: Record<string, string> = {};
  const reserved: Record<string, string> = {};
  if (kv) {
    const active = [...state.locked.map((e) => e.id), ...state.ready.filter((e) => e.reclaim).map((e) => e.id)];
    for (const id of active) {
      try {
        const holder = await kv.get(holderKey(repo, id));
        if (holder) claims[id] = holder;
      } catch {
        // advisory
      }
    }
    // Only the entries ahead of the first one she may take can matter.
    for (const e of state.ready.slice(0, MAX_RESERVATION_LOOKUPS)) {
      let res: { who: string } | null = null;
      try {
        res = await getReservation(kv, repo, e.id);
      } catch {
        res = null;
      }
      if (!res || !res.who) break;
      reserved[e.id] = res.who;
      if (res.who === who) break;
    }
  }
  return { r: { repo, state, cells: plan.cells, claims, reserved }, view };
}

export async function claimNextWork(a: { api: GitHubApi; repos: string[]; grant: Grant; opts: EngineOptions; kv?: ReserveKv }): Promise<string> {
  const { api, repos, grant, opts, kv } = a;
  const who = grant.name;
  const loaded: RepoView[] = [];
  const notes: string[] = [];
  const noCells = new Set<string>();
  for (const repo of repos) {
    try {
      const x = await loadRepo(api, repo, opts, kv, who);
      if (typeof x === "string") {
        notes.push(`${repo}: ${x.split(NL)[0]}`);
        // A repository installed by New project holds only cells/.gitkeep: the peek reports that as an invalid plan with one error, "no cells found".
        const rest = x.split(NL).slice(1).map((l) => l.trim());
        if (x.startsWith("INVALID_PLAN") && rest.length === 1 && rest[0] === "- no cells found") noCells.add(repo);
      } else loaded.push(x);
    } catch (e) {
      notes.push(`${repo}: ERROR ${String((e as Error)?.message ?? e).slice(0, 200)}`);
    }
  }
  if (!repos.length) return `NONE_READY: no repository is in scope for ${who}. Ask the owner which repositories your invite covers.`;

  // Genesis first (design brief 4.4). It needs a repository without cells: the NO_PLAN answer of the peek, or a loaded
  // one with none (a placeholder such as cells/.gitkeep counts as a cell file for the peek).
  for (const repo of repos) {
    const empty = loaded.some((l) => l.r.repo === repo && Object.keys(l.r.cells).length === 0);
    if (!empty && !noCells.has(repo) && !notes.some((n) => n.startsWith(`${repo}: NO_PLAN`))) continue;
    try {
      const reply = await claimGenesisWork({ api, repo, opts, kv, who });
      if (reply !== null) return reply;
    } catch (e) {
      notes.push(`${repo}: ERROR ${String((e as Error)?.message ?? e).slice(0, 200)}`);
    }
  }

  // A repository without cells is not in loaded[], yet an accepted intent there needs its first plan.
  for (const repo of repos) {
    if (!noCells.has(repo) && !notes.some((n) => n.startsWith(`${repo}: NO_PLAN`))) continue;
    try {
      const snap = await freshSnapshot(api, repo, opts, 0);
      if (typeof snap === "string" || snap.blueprint === null) continue;
      const plan = { cfg: loadConfig(snap.blueprint).cfg, cells: {} } as unknown as Loaded;
      const reply = await claimPlanWork({ api, repo, opts, kv, who, snap, state: {} as unknown as State, plan });
      if (reply !== null) return reply;
    } catch (e) {
      notes.push(`${repo}: ERROR ${String((e as Error)?.message ?? e).slice(0, 200)}`);
    }
  }

  // Plan before build (design brief 4.4): the first repository with a plan due answers; null means none is due.
  for (const l of loaded) {
    const reply = await claimPlanWork({ api, repo: l.r.repo, opts, kv, who, snap: l.view.snap, state: l.view.state, plan: l.view.plan });
    if (reply !== null) return reply;
  }

  const item = nextWork(loaded.map((l) => l.r), grant);
  if (!item) {
    if (loaded.length === 1 && !notes.length) {
      // One repository: its own answer (all done, waiting, retry hints) says more than a summary would.
      const only = loaded[0].r.repo;
      return afterClaim(api, only, opts, kv, who, await nextCell(api, only, { ...opts, claim: { kv, who } }, "claim"));
    }
    return [`NONE_READY: nothing to claim for ${who} in ${repos.join(", ")}.`, ...notes.map((n) => `- ${n}`)].join(NL);
  }

  const l = loaded.find((x) => x.r.repo === item.repo)!;
  const alive = item.resume && l.view.state.locked.some((e) => e.id === item.id);
  let reply: string;
  if (alive) {
    // Her own live claim: hand it back as it stands (no takeover, no new attempt).
    const b = l.view.snap.branches[branchOf(item.id)];
    reply = b
      ? await resumeText(api, item.repo, l.view.snap, l.view.plan, item.id, b.oid, parseTrailers(b.message).attempt, kv)
      : `NOT_READY ${item.id} its branch is gone`;
  } else {
    reply = await nextCell(api, item.repo, { ...opts, claim: { kv, who, pin: item.id } }, "claim");
  }
  const out = await afterClaim(api, item.repo, opts, kv, who, reply);
  return CLAIM_LINE.test(out) ? out : `${out}${NL}Another chat was faster: call next_work again.`;
}
