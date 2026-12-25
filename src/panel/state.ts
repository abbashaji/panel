// Builds the PanelState JSON (docs/panel-contracts.md 3.2). Cell logic is NOT duplicated: status, ready, locked and
// waiting come from computeState(); dependents, waves and graph helpers come from plan.ts.
import type { GitHubApi, Snapshot } from "../api.ts";
import { getReservation, type ReserveKv } from "../claim.ts";
import { branchOf, loadPlan, mergedOf, short, type EngineOptions } from "../common.ts";
import { createGitHubApi } from "../github.ts";
import { PROPOSAL_DIR, parseProposal, proposalStatus, summarizeProposal } from "../proposals.ts";
import {
  claimsFromBranches,
  computeState,
  directDependents,
  hardGraph,
  inputsOf,
  leaseOf,
  parseRuns,
  slist,
  superseders,
  transitiveDependents,
  waves,
} from "../plan.ts";
import { STEWARD_BRANCH, isStalled, readTip, stewardStatus, type LeaseTip, type StewardStatus } from "../steward.ts";
import { isFeedback, isRelease, parseTrailers, subjectOf } from "../trailers.ts";
import type { CellType, PanelCell, PanelCounts, PanelDepend, PanelEnv, PanelProposal, PanelState, PanelSteward, PanelStatus } from "./types.ts";

export interface PanelDeps {
  api?: GitHubApi;
  opts?: EngineOptions;
}

import { ownerViewOf } from "./owner_view.ts";

const TTL_MS = 60_000;
const LOCK_PAGES = 5;
const LOCK_MEMO_MAX = 500;
const PR_TTL_MS = 20_000;
const FANOUT = 6;
const STALE_MAX_MS = 10 * 60_000;
const RETRY_AFTER_DEFAULT = 30;
const cache = new Map<string, { key: string; at: number; state: PanelState }>();

type LockHeals = { lock: string | null; heals: PanelHeal[] };
type PrFound = Awaited<ReturnType<GitHubApi["findPr"]>>;
// Lock sha and heals of one branch tip never change, so they are kept per cell and tip oid. Insertion order = age: the oldest goes first.
const lockMemo = new Map<string, LockHeals>();
const prMemo = new Map<string, { at: number; pr: PrFound }>();

function trim(m: Map<string, unknown>, max: number): void {
  while (m.size > max) m.delete(m.keys().next().value as string);
}

function remember(k: string, v: LockHeals): LockHeals {
  lockMemo.delete(k);
  lockMemo.set(k, v);
  trim(lockMemo, LOCK_MEMO_MAX);
  return v;
}

export function clearPanelCache(): void {
  cache.clear();
  lockMemo.clear();
  prMemo.clear();
}

/** A GitHub rate limit is HTTP 403 or 429. Uses the error's status, else a status number in its message. */
export function isRateLimit(e: unknown): boolean {
  const s = (e as { status?: unknown } | null)?.status;
  if (typeof s === "number") return s === 403 || s === 429;
  return /\b(403|429)\b/.test(String((e as Error | null)?.message ?? ""));
}

/** Seconds the panel should wait before asking again: the error's retryAfter, else 'retry-after N' in its message, else 30. */
export function retryAfterSeconds(e: unknown): number {
  const r = (e as { retryAfter?: unknown } | null)?.retryAfter;
  const n = typeof r === "number" ? r : typeof r === "string" ? Number(r) : NaN;
  const m = /retry[- ]after[:= ]+(\d+)/i.exec(String((e as Error | null)?.message ?? ""));
  const v = Number.isFinite(n) && n > 0 ? n : m ? Number(m[1]) : RETRY_AFTER_DEFAULT;
  return Math.min(3600, Math.max(1, Math.ceil(v)));
}

/** Like Promise.all(items.map(fn)) but at most `limit` calls run at once. The result keeps the order of items. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** findPr kept for 20 s per branch. A failing call degrades to null and is not kept. */
async function findPrMemo(api: GitHubApi, repo: string, branch: string, now: number): Promise<PrFound> {
  const k = `${repo}@${branch}`;
  const hit = prMemo.get(k);
  if (hit && now >= hit.at && now - hit.at < PR_TTL_MS) return hit.pr;
  try {
    const pr = await api.findPr(repo, branch);
    prMemo.delete(k);
    prMemo.set(k, { at: now, pr });
    trim(prMemo, LOCK_MEMO_MAX);
    return pr;
  } catch {
    return null;
  }
}

function defaultOptions(env: PanelEnv): EngineOptions {
  return {
    mainBranch: env.MAIN_BRANCH || "main",
    historyPages: Math.max(0, Number(env.HISTORY_PAGES ?? 3) || 0),
    now: () => Date.now(),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    uuid: () => crypto.randomUUID(),
  };
}

type PanelHeal = NonNullable<PanelState["healLog"]>[number];

/** The part of a commit the heal reader needs. committedDate is used when the API provides it. */
export interface HealCommit {
  message: string;
  committedDate?: string;
}

const HEAL_SUBJECT = /^heal\((C-\d+)\):[ \t]*(.+?)[ \t]*$/;
const HEAL_TRAILER = /^heal:[ \t]*(.*?)[ \t]*$/;
const TRAILER_LINE = /^[A-Za-z][A-Za-z0-9-]*:(?:[ \t]|$)/;
const NOTE_MAX = 160;
const LOG_MAX = 20;

/** One heal commit of <cell>, or null. Needs subject 'heal(<cell>): <kind>' and a trailer 'heal: <kind>' with the same kind. */
export function parseHeal(cell: string, c: HealCommit, fallbackAt = ""): PanelHeal | null {
  const lines = (typeof c?.message === "string" ? c.message : "").split(/\r?\n/);
  const m = HEAL_SUBJECT.exec(lines[0] ?? "");
  if (!m || m[1] !== cell) return null;
  const kind = m[2];
  const rest = lines.slice(1);
  const trailer = rest.map((l) => HEAL_TRAILER.exec(l)).find((x) => x !== null);
  if (!trailer || trailer[1] !== kind) return null;
  let end = rest.length;
  while (end > 0 && (rest[end - 1].trim() === "" || TRAILER_LINE.test(rest[end - 1]))) end--;
  const note = rest.slice(0, end).join(" ").replace(/\s+/g, " ").trim().slice(0, NOTE_MAX);
  const at = typeof c.committedDate === "string" && c.committedDate ? c.committedDate : fallbackAt;
  return { cell, kind, at, note };
}

/** Heal commits of one branch, in the order given (newest first). */
export function healsOf(cell: string, commits: HealCommit[], fallbackAt = ""): PanelHeal[] {
  const out: PanelHeal[] = [];
  for (const c of commits) {
    const h = parseHeal(cell, c, fallbackAt);
    if (h) out.push(h);
  }
  return out;
}

/** Newest first (stable for equal or unreadable times), at most 20. */
export function buildHealLog(entries: PanelHeal[]): PanelHeal[] {
  const t = (h: PanelHeal): number => {
    const n = Date.parse(h.at);
    return Number.isNaN(n) ? -Infinity : n;
  };
  return [...entries]
    .sort((a, b) => {
      const ta = t(a);
      const tb = t(b);
      return ta === tb ? 0 : ta < tb ? 1 : -1;
    })
    .slice(0, LOG_MAX);
}

/**
 * The lock sha and the heal commits of one branch from the same commit pages (no extra API call). Heal commits come after
 * the claim, so every page walked up to the claim covers them. tipAt is the fallback time when a commit has no date.
 */
async function lockAndHeals(api: GitHubApi, repo: string, id: string, tipOid: string, tipAt: string): Promise<LockHeals> {
  const mk = `${repo}@${id}@${tipOid}`;
  const known = lockMemo.get(mk);
  if (known) return known;
  const re = new RegExp(`^(claim|takeover|adopt)\\(${id}\\):`);
  const heals: PanelHeal[] = [];
  try {
    for (let page = 1; page <= LOCK_PAGES; page++) {
      const commits = await api.branchCommits(repo, branchOf(id), page, 100);
      if (!commits || commits.length === 0) return { lock: null, heals };
      heals.push(...healsOf(id, commits as HealCommit[], tipAt));
      const hit = commits.find((c) => re.test(subjectOf(c.message)));
      if (hit) return remember(mk, { lock: short(hit.oid), heals });
      // a short page is the end of the branch: the claim is not there, and older pages would only be empty
      if (commits.length < 100) return remember(mk, { lock: null, heals });
    }
    return remember(mk, { lock: null, heals });
  } catch {
    /* the lock sha and the heals are optional */
  }
  return { lock: null, heals };
}

type PanelReservation = Pick<PanelCell, "reservedBy" | "reservedAt">;
const UNRESERVED: PanelReservation = { reservedBy: null, reservedAt: null };

/** Both fields come from one KV read, so they are set together or are both null. */
async function reservationOf(env: PanelEnv, repo: string, id: string): Promise<PanelReservation> {
  try {
    const kv = env.OAUTH_KV as unknown as ReserveKv | undefined;
    const res = kv ? await getReservation(kv, repo, id) : null;
    if (!res) return UNRESERVED;
    const at = Date.parse(res.at);
    return Number.isNaN(at) ? UNRESERVED : { reservedBy: res.who, reservedAt: new Date(at).toISOString() };
  } catch {
    return UNRESERVED;
  }
}

export function toPanelSteward(st: StewardStatus, problems: number): PanelSteward {
  return {
    status: st.state,
    holder: st.state === "none" ? null : st.holder,
    minutesLeft: st.state === "active" ? st.minutesLeft : null,
    expiredMinutesAgo: st.state === "expired" ? st.expiredMinutesAgo : null,
    problems,
  };
}

/** The Steward lease is outside cell/, so it may be missing from the snapshot: read it directly then. Never fails. */
async function stewardOf(api: GitHubApi, repo: string, snap: { branches: Record<string, unknown> }, leaseMinutes: number, now: number, problems: number): Promise<PanelSteward> {
  let tip = (snap.branches?.[STEWARD_BRANCH] as LeaseTip | undefined) ?? null;
  if (!tip) {
    try {
      tip = await readTip(api, repo, STEWARD_BRANCH);
    } catch {
      tip = null;
    }
  }
  const lm = Number.isInteger(leaseMinutes) && leaseMinutes > 0 ? leaseMinutes : 60;
  return toPanelSteward(stewardStatus(tip, now, lm), problems);
}

/** The reservation fields and the Steward lease age change without any git change, so they are never served from the cache. */
/**
 * The proposals field (docs/v2/proposals.md): ONE proposalsTree call per state build, kept with the cached state (so no new polling).
 * An api without the method, no proposals/ directory or any failure leaves the field out; it never breaks the state.
 */
async function proposalsOf(api: GitHubApi, repo: string, ref: string, cellFileNames: string[]): Promise<PanelProposal[] | undefined> {
  try {
    const tree = await api.proposalsTree?.(repo, ref);
    if (!tree) return undefined;
    const onMain = cellFileNames.map((n) => /^(C-\d{3,})\.yaml$/.exec(n)?.[1]).filter((x): x is string => !!x);
    const prefix = `${PROPOSAL_DIR}/`;
    const out: PanelProposal[] = [];
    for (const wave of Object.keys(tree.waveShas).sort()) {
      const dir = `${prefix}${wave}/`;
      const files: Record<string, string> = {};
      for (const [path, text] of Object.entries(tree.files)) if (path.startsWith(dir)) files[path.slice(dir.length)] = text;
      const proposal = parseProposal(wave, files);
      out.push({
        wave,
        title: proposal.title,
        final: proposal.final,
        status: proposalStatus(proposal.cells.map((c) => c.id), onMain),
        tree_sha: tree.waveShas[wave],
        cells: summarizeProposal(proposal),
      });
    }
    return out.length ? out : undefined;
  } catch {
    return undefined;
  }
}

async function withReservations(env: PanelEnv, repo: string, state: PanelState, steward?: PanelSteward): Promise<PanelState> {
  const cells = await Promise.all(
    state.cells.map(async (c) => ({ ...c, ...(c.status === "done" ? UNRESERVED : await reservationOf(env, repo, c.id)) })),
  );
  return { ...state, ...(steward ? { steward } : {}), cells };
}

export async function buildPanelState(env: PanelEnv, repo: string, deps: PanelDeps = {}): Promise<PanelState> {
  const opts = deps.opts ?? defaultOptions(env);
  let api = deps.api;
  if (!api) {
    if (!env.GITHUB_TOKEN) throw new Error("NOT_CONFIGURED: GITHUB_TOKEN secret is not set");
    api = createGitHubApi(env.GITHUB_TOKEN);
  }
  const now = opts.now();
  const ck = `${repo}@${opts.mainBranch}`;
  let snap: Snapshot;
  try {
    snap = await api.snapshot(repo, opts.mainBranch, opts.historyPages);
  } catch (e) {
    // GitHub cannot be read right now (rate limit, 5xx, network): the last good state, if it is at most 10 minutes old, beats an error
    const prev = cache.get(ck);
    if (!prev || now - prev.at > STALE_MAX_MS) throw e;
    const reason = isRateLimit(e) ? "GitHub is rate limiting the Worker; retrying" : "GitHub is not answering the Worker; retrying";
    return withReservations(env, repo, { ...prev.state, stale: { reason, since: prev.state.generatedAt } });
  }
  if (snap.blueprint === null) throw new Error("NOT_INITIALIZED: this repository has no Blueprint (blueprint.yaml)");
  const plan = loadPlan(repo, snap, opts);
  // A new project has no cells yet (only cells/.gitkeep): its page and inbox must still open.
  const noCells = plan.errors.length === 1 && plan.errors[0] === "no cells found";
  if (plan.errors.length && !noCells) throw new Error(`INVALID_PLAN: ${plan.errors[0]}`);
  const leaseMinutes = Number(plan.cfg.lease_minutes);

  const tips = Object.keys(snap.branches).sort().map((n) => `${n}:${snap.branches[n].oid}`);
  const key = [snap.mainOid, ...tips].join("|");
  const hit = cache.get(ck);
  if (hit && hit.key === key && now - hit.at < TTL_MS) {
    const fresh = await stewardOf(api, repo, snap, leaseMinutes, now, hit.state.steward?.problems ?? 0);
    return withReservations(env, repo, hit.state, fresh);
  }

  const { cfg } = plan;
  const cells = noCells ? {} : plan.cells;
  const merged = mergedOf(snap);
  const claims = claimsFromBranches(snap.branches, now);
  const released: string[] = [];
  const feedback: string[] = [];
  const attempts: Record<string, number> = {};
  for (const [name, b] of Object.entries(snap.branches)) {
    const m = /^cell\/(C-\d+)$/.exec(name);
    if (!m) continue;
    if (isRelease(b.message)) released.push(m[1]);
    if (isFeedback(b.message)) feedback.push(m[1]);
    attempts[m[1]] = parseTrailers(b.message).attempt;
  }
  let ci: Record<string, number> = {};
  const compute = () =>
    computeState(cells, merged, claims, cfg.lease_minutes, ci, cfg.max_ci_minutes, cfg.bottleneck_threshold, {
      criticalLeaseMinutes: cfg.critical_lease_minutes,
      criticalChainThreshold: cfg.critical_chain_threshold,
      criticalTransitiveThreshold: cfg.critical_transitive_threshold,
      parkMaxMinutes: cfg.park_max_minutes,
      maxAttempts: cfg.max_attempts,
      released,
      attempts,
      feedback,
    });
  let state = compute();
  if (state.ready.some((r) => r.reclaim)) {
    try {
      ci = parseRuns(await api.activeRuns(repo), now);
      state = compute();
    } catch {
      /* commit lease only */
    }
  }

  const ready = new Map(state.ready.map((r) => [r.id, r]));
  const locked = new Map(state.locked.map((r) => [r.id, r]));
  const waiting = new Map(state.waiting.map((r) => [r.id, r]));
  const split = new Set((state.needs_split ?? []).map((r) => r.id));
  const human = new Set((state.needs_human ?? []).map((r) => r.id));
  const sup = superseders(cells);
  // A cell that another cell supersedes and that never merged is replaced: it stays in the graph but is not live.
  const replaced = (id: string): boolean => id in sup && !merged.has(id);
  const hasReplaced = Object.keys(cells).some(replaced);

  const ids = Object.keys(cells).sort();
  const direct = directDependents(cells);
  const trans = transitiveDependents(cells);
  const graph = hardGraph(cells);
  const wave: Record<string, number> = {};
  for (const [lv, list] of Object.entries(waves(cells))) for (const id of list) wave[id] = Number(lv);
  const dependents: Record<string, string[]> = {};
  for (const id of ids) dependents[id] = [];
  // Replaced cells are not dependents of anything.
  for (const [c, ds] of Object.entries(graph)) if (!replaced(c)) for (const d of ds) dependents[d].push(c);
  const depth: Record<string, number> = {};
  const dp = (n: string): number => (depth[n] ??= 1 + Math.max(0, ...dependents[n].map(dp)));
  // Without replaced cells these are exactly the plan.ts values; with them, only live dependents are counted.
  const directOf = (id: string): number => (hasReplaced ? dependents[id].length : direct[id]);
  const transOf = (id: string): number => {
    if (!hasReplaced) return trans[id];
    const seen = new Set<string>();
    const stack = [...dependents[id]];
    while (stack.length) {
      const n = stack.pop()!;
      if (seen.has(n)) continue;
      seen.add(n);
      stack.push(...dependents[n]);
    }
    return seen.size;
  };
  // Same rule as computeState (which only reports it for ready cells): the panel needs it for every cell.
  const isCritical = (id: string) =>
    directOf(id) >= cfg.bottleneck_threshold || dp(id) - 1 >= cfg.critical_chain_threshold || transOf(id) >= cfg.critical_transitive_threshold;

  const statusOf = (id: string): PanelStatus => {
    if (merged.has(id)) return "done";
    if (locked.has(id)) return "running";
    if (ready.has(id)) return ready.get(id)!.reclaim ? "expired" : "ready";
    if (human.has(id)) return "needs_human";
    if (split.has(id)) return "needs_split";
    return "waiting";
  };

  const healsByCell: Record<string, PanelHeal[]> = {};
  const cellsOut: PanelCell[] = await mapLimit(
    ids,
    FANOUT,
    async (id) => {
      const c = cells[id];
      const status = statusOf(id);
      const b = snap.branches[branchOf(id)];
      const critical = isCritical(id);
      let lease: PanelCell["lease"] = null;
      if (b && locked.has(id)) {
        const l = locked.get(id)!;
        lease = { minutesLeft: l.minutes_left, expiredMinutesAgo: null, ci: !!l.ci };
      } else if (b && (status === "expired" || status === "needs_split" || status === "needs_human")) {
        let len = leaseOf(c, cfg.lease_minutes);
        if (critical) len = Math.min(len, cfg.critical_lease_minutes);
        lease = { minutesLeft: 0, expiredMinutesAgo: Math.max(0, Math.round((claims[id] ?? 0) - len)), ci: false };
      }
      const depends: PanelDepend[] = [];
      for (const i of inputsOf(c)) {
        if (typeof i.from === "string" && i.from in cells && !depends.some((d) => d.id === i.from)) {
          depends.push({ id: i.from, kind: i.kind === "contract" ? "contract" : "implementation" });
        }
      }
      for (const a of slist(c, "after")) if (a in cells && !depends.some((d) => d.id === a)) depends.push({ id: a, kind: "implementation" });

      let pr: PanelCell["pr"] = null;
      let lock: string | null = null;
      if (b) {
        const [p, li] = await Promise.all([
          findPrMemo(api, repo, branchOf(id), now),
          lockAndHeals(api, repo, id, b.oid, b.committedDate),
        ]);
        lock = li.lock;
        healsByCell[id] = li.heals;
        if (p) pr = { number: p.number, state: p.merged ? "merged" : p.state === "open" ? "open" : "closed" };
      }
      // Ready again after a release/handoff, or a branch whose lease ran out: the next claim resumes it.
      const resumable = !!b && (status === "expired" || (status === "ready" && released.includes(id)));
      const blockedBy = waiting.get(id)?.blocked_by ?? (status === "waiting" && id in sup ? sup[id].filter((x) => !merged.has(x)) : []);
      return {
        id,
        title: String(c.title ?? id),
        type: (c.type === "skeleton" || c.type === "integration" ? c.type : "normal") as CellType,
        priority: Number.isInteger(c.priority) ? (c.priority as number) : 0,
        status,
        critical,
        wave: wave[id] ?? 0,
        depends,
        blockedBy,
        directDependents: directOf(id),
        transitiveDependents: transOf(id),
        sha: { lock, tip: b ? short(b.oid) : null, merged: null },
        lease,
        attempts: attempts[id] ?? 0,
        maxAttempts: cfg.max_attempts,
        lastCommit: b ? { subject: subjectOf(b.message), next: parseTrailers(b.message).next ?? null, at: b.committedDate } : null,
        ...(status === "done" ? UNRESERVED : await reservationOf(env, repo, id)),
        pr,
        resumable,
        allowedPaths: slist(c, "allowed_paths"),
        provides: slist(c, "provides"),
        inputs: inputsOf(c).map((i) => String(i.from)),
        ...(replaced(id) ? { supersededBy: [...sup[id]].sort() } : {}),
        ...(healsByCell[id]?.length ? { heals: healsByCell[id].length } : {}),
        ...(status === "running" && b && isStalled(id, b.message, claims[id]) ? { stalled: true } : {}),
      };
    },
  );

  const counts: PanelCounts = { done: 0, running: 0, ready: 0, waiting: 0, expired: 0, needs_human: 0, needs_split: 0 };
  for (const c of cellsOut) if (!c.supersededBy) counts[c.status]++;
  let bottleneck: PanelState["bottleneck"] = null;
  for (const c of cellsOut) {
    if (c.status === "done" || c.supersededBy || c.transitiveDependents === 0) continue;
    if (!bottleneck || c.transitiveDependents > bottleneck.blocks) bottleneck = { id: c.id, blocks: c.transitiveDependents };
  }

  const healLog = buildHealLog(ids.flatMap((id) => healsByCell[id] ?? []));
  const proposals = await proposalsOf(api, repo, opts.mainBranch, Object.keys(snap.cellFiles));
  const owner = await ownerViewOf(api, repo, opts.mainBranch, snap.blueprint, Object.fromEntries(cellsOut.map((c) => [c.id, c.status])), { now, leaseMinutes });
  const out: PanelState = {
    repo,
    project: String(cfg.project ?? repo.split("/")[1] ?? repo),
    mainSha: short(snap.mainOid),
    generatedAt: new Date(now).toISOString(),
    counts,
    cells: cellsOut,
    bottleneck,
    steward: await stewardOf(api, repo, snap, leaseMinutes, now, human.size + split.size),
    ...(healLog.length ? { healLog } : {}),
    ...(proposals ? { proposals } : {}),
    ...(owner.inbox ? { inbox: owner.inbox } : {}),
    ...(owner.status ? { status: owner.status } : {}),
    ...(owner.plans ? { plans: owner.plans } : {}),
  };
  cache.set(ck, { key, at: now, state: out });
  return out;
}
