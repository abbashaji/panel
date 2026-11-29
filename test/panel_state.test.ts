import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { ApiError, type GitHubApi, type Snapshot } from "../src/api.ts";
import { FakeGitHub } from "./fakegh.ts";
import { handlePanelRequest } from "../src/panel/router.ts";
import { clearPlanCache } from "../src/common.ts";
import { claimsFromBranches, computeState, loadCells, loadConfig } from "../src/plan.ts";
import { buildPanelState, clearPanelCache } from "../src/panel/state.ts";
import { handlePanelAction } from "../src/panel/actions.ts";
import { COOKIE, makeSession } from "../src/panel/auth.ts";

const NOW = Date.parse("2026-11-04T12:00:00Z");
const opts = { mainBranch: "main", historyPages: 0, now: () => NOW, sleep: async () => {}, uuid: () => "u" };
const iso = (minAgo: number) => new Date(NOW - minAgo * 60000).toISOString();
const oid = (c: string) => c.repeat(40);

function cellYaml(id: string, after: string[] = []): string {
  return [
    `id: ${id}`, `title: Cell ${id}`, "type: normal", "priority: 0", "goal: |", `  do ${id}`,
    `after: [${after.join(", ")}]`, "provides: []", "read: []", "allowed_paths:", `  - src/${id}.ts`,
    "outputs:", `  - src/${id}.ts`, "acceptance:", "  - cmd: npm test", "notes: ok", "",
  ].join("\n");
}

// C-000 done; C-001 ready; C-002 running; C-003 expired; C-004 <- C-001; C-005, C-006, C-007 <- C-004; C-008 <- C-005
const DEPS: Record<string, string[]> = {
  "C-000": [], "C-001": ["C-000"], "C-002": ["C-000"], "C-003": ["C-000"],
  "C-004": ["C-001"], "C-005": ["C-004"], "C-006": ["C-004"], "C-007": ["C-004"], "C-008": ["C-005"],
};

function snapshot(mergedIds: string[] = ["C-000"]): Snapshot {
  const cellFiles: Record<string, string> = {};
  for (const [id, after] of Object.entries(DEPS)) cellFiles[`${id}.yaml`] = cellYaml(id, after);
  return {
    mainOid: oid("a"), mainTreeOid: oid("b"), cellFiles, blueprint: "project: demo\nmain_branch: main\n",
    branches: {
      "cell/C-002": { oid: oid("c"), treeOid: oid("d"), committedDate: iso(10), message: "cell: wip\n\nnext: write tests" },
      "cell/C-003": { oid: oid("e"), treeOid: oid("f"), committedDate: iso(200), message: "cell: wip\n\nnext: continue" },
    },
    subjects: mergedIds.map((m) => `cell(${m}): done`), historyComplete: true,
  };
}

function fakeApi(snap: Snapshot): GitHubApi {
  const commits: Record<string, { oid: string; treeOid: string; message: string }[]> = {
    "cell/C-002": [
      { oid: oid("c"), treeOid: oid("d"), message: "cell: wip\n\nnext: write tests" },
      { oid: "7d3e1b0" + "0".repeat(33), treeOid: oid("d"), message: "claim(C-002): lock x" },
    ],
    "cell/C-003": [{ oid: oid("e"), treeOid: oid("f"), message: "takeover(C-003): lock y" }],
  };
  return {
    snapshot: async () => snap,
    branchCommits: async (_r: string, b: string, page: number) => (page === 1 ? (commits[b] ?? null) : []),
    findPr: async (_r: string, b: string) => (b === "cell/C-002" ? { number: 12, state: "open", merged: false, url: "" } : null),
    activeRuns: async () => [],
  } as unknown as GitHubApi;
}

const kv = { get: async (k: string) => (k === "reserve:o/r:C-001" ? JSON.stringify({ who: "Ann", at: iso(2) }) : null) };
const env = { OAUTH_KV: kv, GITHUB_TOKEN: "t" } as any;

beforeEach(() => {
  clearPlanCache();
  clearPanelCache();
});

test("statuses, counts, waves and critical", async () => {
  const s = await buildPanelState(env, "o/r", { api: fakeApi(snapshot()), opts });
  const st = Object.fromEntries(s.cells.map((c) => [c.id, c.status]));
  assert.equal(st["C-000"], "done");
  assert.equal(st["C-001"], "ready");
  assert.equal(st["C-002"], "running");
  assert.equal(st["C-003"], "expired");
  for (const id of ["C-004", "C-005", "C-006", "C-007", "C-008"]) assert.equal(st[id], "waiting");
  assert.deepEqual(s.counts, { done: 1, running: 1, ready: 1, waiting: 5, expired: 1, needs_human: 0, needs_split: 0 });
  const by = Object.fromEntries(s.cells.map((c) => [c.id, c]));
  assert.equal(by["C-000"].wave, 0);
  assert.equal(by["C-004"].wave, 2);
  assert.equal(by["C-001"].critical, true);
  assert.equal(by["C-004"].critical, false);
  assert.deepEqual(by["C-004"].blockedBy, ["C-001"]);
  assert.deepEqual(by["C-004"].depends, [{ id: "C-001", kind: "implementation" }]);
  assert.equal(by["C-000"].directDependents, 3);
  assert.equal(s.mainSha, "aaaaaaa");
  assert.equal(s.project, "demo");
  assert.equal(s.cells[0].sha.merged, null);
});

test("parity with computeState on the same fixture", async () => {
  const snap = snapshot();
  const s = await buildPanelState(env, "o/r", { api: fakeApi(snap), opts });
  const cells = loadCells(snap.cellFiles).cells;
  const { cfg } = loadConfig(snap.blueprint);
  const st = computeState(cells, ["C-000"], claimsFromBranches(snap.branches, NOW), cfg.lease_minutes, {}, cfg.max_ci_minutes, cfg.bottleneck_threshold, {
    criticalLeaseMinutes: cfg.critical_lease_minutes, criticalChainThreshold: cfg.critical_chain_threshold,
    criticalTransitiveThreshold: cfg.critical_transitive_threshold, parkMaxMinutes: cfg.park_max_minutes, maxAttempts: cfg.max_attempts,
  });
  const ids = (status: string[]) => s.cells.filter((c) => status.includes(c.status)).map((c) => c.id).sort();
  assert.deepEqual(ids(["ready", "expired"]), st.ready.map((r) => r.id).sort());
  assert.deepEqual(ids(["running"]), st.locked.map((r) => r.id).sort());
  assert.deepEqual(ids(["waiting"]), st.waiting.map((r) => r.id).sort());
});

test("bottleneck is the not-done cell with most transitive dependents", async () => {
  const s = await buildPanelState(env, "o/r", { api: fakeApi(snapshot()), opts });
  assert.deepEqual(s.bottleneck, { id: "C-001", blocks: 5 });
  clearPanelCache();
  clearPlanCache();
  const all = await buildPanelState(env, "o/r", { api: fakeApi(snapshot(Object.keys(DEPS))), opts });
  assert.equal(all.bottleneck, null);
  assert.equal(all.counts.done, 9);
});

test("lease, shas, last commit, pr and reservation", async () => {
  const s = await buildPanelState(env, "o/r", { api: fakeApi(snapshot()), opts });
  const by = Object.fromEntries(s.cells.map((c) => [c.id, c]));
  assert.deepEqual(by["C-002"].lease, { minutesLeft: 50, expiredMinutesAgo: null, ci: false });
  assert.equal(by["C-002"].sha.lock, "7d3e1b0");
  assert.equal(by["C-002"].sha.tip, "ccccccc");
  assert.equal(by["C-002"].lastCommit?.next, "write tests");
  assert.deepEqual(by["C-002"].pr, { number: 12, state: "open" });
  assert.deepEqual(by["C-003"].lease, { minutesLeft: 0, expiredMinutesAgo: 140, ci: false });
  assert.equal(by["C-003"].sha.lock, "eeeeeee");
  assert.equal(by["C-001"].lease, null);
  assert.equal(by["C-001"].lastCommit, null);
  assert.equal(by["C-001"].pr, null);
  assert.equal(by["C-001"].reservedBy, "Ann");
  assert.equal(by["C-001"].reservedAt, iso(2));
  assert.equal(by["C-000"].reservedBy, null);
  assert.equal(by["C-000"].reservedAt, null);
  for (const c of s.cells) assert.equal(c.reservedAt === null, c.reservedBy === null);
});

function liveKv() {
  const m = new Map<string, string>();
  return { m, get: async (k: string) => m.get(k) ?? null, put: async (k: string, v: string) => void m.set(k, v), delete: async (k: string) => void m.delete(k) };
}
const reservedOf = (s: any, id: string) => s.cells.find((c: any) => c.id === id).reservedBy;
const reservedAtOf = (s: any, id: string) => s.cells.find((c: any) => c.id === id).reservedAt;

test("reservedAt follows the KV value outside the cache and is null for an unreadable time", async () => {
  const k = liveKv();
  const e = { OAUTH_KV: k, GITHUB_TOKEN: "t" } as any;
  const api = fakeApi(snapshot());
  const read = () => buildPanelState(e, "o/r", { api, opts });
  assert.equal(reservedAtOf(await read(), "C-001"), null);
  for (const at of [iso(3), iso(1)]) {
    k.m.set("reserve:o/r:C-001", JSON.stringify({ who: "Bob", at }));
    assert.equal(reservedAtOf(await read(), "C-001"), at);
  }
  k.m.set("reserve:o/r:C-001", JSON.stringify({ who: "Bob", at: "x" }));
  const bad = await read();
  assert.equal(reservedOf(bad, "C-001"), null);
  assert.equal(reservedAtOf(bad, "C-001"), null);
  k.m.delete("reserve:o/r:C-001");
  assert.equal(reservedAtOf(await read(), "C-001"), null);
});

test("reservedBy is read outside the cache: reserve and release show at once", async () => {
  const k = liveKv();
  const e = { OAUTH_KV: k, GITHUB_TOKEN: "t" } as any;
  const api = fakeApi(snapshot());
  assert.equal(reservedOf(await buildPanelState(e, "o/r", { api, opts }), "C-001"), null);
  k.m.set("reserve:o/r:C-001", JSON.stringify({ who: "Bob", at: iso(0) }));
  assert.equal(reservedOf(await buildPanelState(e, "o/r", { api, opts }), "C-001"), "Bob");
  k.m.delete("reserve:o/r:C-001");
  assert.equal(reservedOf(await buildPanelState(e, "o/r", { api, opts }), "C-001"), null);
});

test("resumable: expired and released cells are resumable, running and fresh ready are not", async () => {
  const snap = snapshot();
  snap.branches["cell/C-001"] = { oid: oid("1"), treeOid: oid("2"), committedDate: iso(5), message: "release(C-001): handoff\n\nnext: continue" };
  const s = await buildPanelState(env, "o/r", { api: fakeApi(snap), opts });
  const by = Object.fromEntries(s.cells.map((c) => [c.id, c]));
  assert.ok(["ready", "expired"].includes(by["C-001"].status));
  assert.equal(by["C-001"].resumable, true);
  assert.equal(by["C-003"].resumable, true);
  assert.equal(by["C-002"].resumable, false);
  assert.equal(by["C-000"].resumable, false);
  assert.equal(by["C-005"].resumable, false);
  clearPanelCache();
  clearPlanCache();
  const plain = await buildPanelState(env, "o/r", { api: fakeApi(snapshot()), opts });
  assert.equal(plain.cells.find((c) => c.id === "C-001")!.resumable, false);
});

test("an action clears the panel cache so the next state is rebuilt", async () => {
  const e = { OAUTH_KV: liveKv(), GITHUB_TOKEN: "t", PANEL_TOKEN: "pw", ADMIN_TOKEN: "adm", ALLOWED_REPOS: "o/r" } as any;
  let builds = 0;
  const base: any = fakeApi(snapshot());
  const api = { ...base, findPr: async (...a: any[]) => (builds++, base.findPr(...a)) } as unknown as GitHubApi;
  await buildPanelState(e, "o/r", { api, opts });
  const n1 = builds;
  assert.ok(n1 > 0);
  await buildPanelState(e, "o/r", { api, opts });
  assert.equal(builds, n1);
  const req = new Request("https://x.test/panel/api/release", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: `${COOKIE}=${await makeSession(e)}` },
    body: JSON.stringify({ repo: "o/r", cell_id: "C-003", admin_key: "adm" }),
  });
  const res = await handlePanelAction(req, e, {} as any, "/panel/api/release", {
    takeover: async () => "RELEASED C-003",
    cellInfo: async () => ({ id: "C-003", status: "ready", resumable: true }),
  });
  assert.equal(res!.status, 200);
  await buildPanelState(e, "o/r", { api, opts });
  assert.ok(builds > n1);
});

// --- C-047: replaced (superseded, never merged) cells ---
function supSnapshot(mergedIds: string[], defs: Record<string, { after: string[]; supersedes?: string[] }>): Snapshot {
  const cellFiles: Record<string, string> = {};
  for (const [id, d] of Object.entries(defs)) {
    cellFiles[`${id}.yaml`] = cellYaml(id, d.after) + (d.supersedes ? `supersedes:\n${d.supersedes.map((s) => `  - ${s}`).join("\n")}\n` : "");
  }
  return {
    mainOid: oid("a"), mainTreeOid: oid("b"), cellFiles, blueprint: "project: demo\nmain_branch: main\n", branches: {},
    subjects: mergedIds.map((m) => `cell(${m}): done`), historyComplete: true,
  };
}

test("superseded unmerged cell has supersededBy and is not counted", async () => {
  const snap = supSnapshot(["C-000"], {
    "C-000": { after: [] },
    "C-010": { after: ["C-000"] },
    "C-011": { after: ["C-000"], supersedes: ["C-010"] },
    "C-013": { after: ["C-000"], supersedes: ["C-010"] },
    "C-012": { after: ["C-010"] },
  });
  const s = await buildPanelState(env, "o/r", { api: fakeApi(snap), opts });
  const by = Object.fromEntries(s.cells.map((c) => [c.id, c]));
  assert.deepEqual(by["C-010"].supersededBy, ["C-011", "C-013"]);
  assert.equal(by["C-010"].status, "waiting");
  for (const id of ["C-000", "C-011", "C-012", "C-013"]) assert.equal("supersededBy" in by[id], false);
  assert.deepEqual(s.counts, { done: 1, running: 0, ready: 2, waiting: 1, expired: 0, needs_human: 0, needs_split: 0 });
  const live = Object.values(s.counts).reduce((a, b) => a + b, 0);
  assert.equal(live, s.cells.length - 1);
});

test("dependents of a replaced cell wait on its superseders", async () => {
  const snap = supSnapshot(["C-000"], {
    "C-000": { after: [] },
    "C-010": { after: ["C-000"] },
    "C-011": { after: ["C-000"], supersedes: ["C-010"] },
    "C-012": { after: ["C-010"] },
  });
  const s = await buildPanelState(env, "o/r", { api: fakeApi(snap), opts });
  const by = Object.fromEntries(s.cells.map((c) => [c.id, c]));
  assert.equal(by["C-012"].status, "waiting");
  assert.ok(by["C-012"].blockedBy.includes("C-011"));
  assert.equal(by["C-012"].blockedBy.includes("C-010"), false);
  // the replaced cell is not a dependent of C-000
  assert.equal(by["C-000"].directDependents, 1);
});

test("superseded cell that merged first is done without supersededBy", async () => {
  const snap = supSnapshot(["C-000", "C-020"], {
    "C-000": { after: [] },
    "C-020": { after: ["C-000"] },
    "C-021": { after: ["C-000"], supersedes: ["C-020"] },
  });
  const s = await buildPanelState(env, "o/r", { api: fakeApi(snap), opts });
  const by = Object.fromEntries(s.cells.map((c) => [c.id, c]));
  assert.equal(by["C-020"].status, "done");
  assert.equal("supersededBy" in by["C-020"], false);
  assert.equal(s.counts.done, 2);
});

test("a plan without supersedes has no supersededBy and counts every cell", async () => {
  const s = await buildPanelState(env, "o/r", { api: fakeApi(snapshot()), opts });
  assert.equal(s.cells.some((c) => "supersededBy" in c), false);
  assert.equal(Object.values(s.counts).reduce((a, b) => a + b, 0), s.cells.length);
});

// --- C-086: a running cell that stopped after a heal note is stalled ---
const stalledOf = async (message: string, idle: number) => {
  const snap = snapshot();
  snap.branches["cell/C-002"] = { oid: oid("c"), treeOid: oid("d"), committedDate: iso(idle), message };
  const s = await buildPanelState(env, "o/r", { api: fakeApi(snap), opts });
  return s.cells.find((c) => c.id === "C-002")!;
};
const HEAL_NOTE = "heal(C-002): note\n\nstopped after this note\n\nheal: note";

test("a running cell whose tip is a heal note idle 10 minutes is stalled", async () => {
  const c = await stalledOf(HEAL_NOTE, 10);
  assert.equal(c.status, "running");
  assert.equal(c.stalled, true);
});

test("a heal note idle 5 minutes has no stalled field", async () => {
  const c = await stalledOf(HEAL_NOTE, 5);
  assert.equal(c.status, "running");
  assert.equal("stalled" in c, false);
});

test("a running cell with a WIP tip has no stalled field", async () => {
  const c = await stalledOf("cell: wip\n\nnext: write tests", 10);
  assert.equal(c.status, "running");
  assert.equal("stalled" in c, false);
});

test("a cell in feedback keeps needs_human and has no stalled field", async () => {
  const c = await stalledOf("feedback(C-002): need a decision\n\nnext: wait", 10);
  assert.equal(c.status, "needs_human");
  assert.equal("stalled" in c, false);
});

// --- C-110: far fewer GitHub calls, stale state, rate limit ---
const IDS6 = ["C-101", "C-102", "C-103", "C-104", "C-105", "C-106"];

function runningGh(ids: string[]) {
  const gh = new FakeGitHub();
  // The Steward lease lookup may read a branch too; only the per-cell reads (cell/* branches) are the fan-out these tests count.
  const branchCommits = gh.branchCommits.bind(gh);
  gh.branchCommits = async (repo: string, branch: string, page: number, perPage: number) => {
    const out = await branchCommits(repo, branch, page, perPage);
    if (!branch.startsWith("cell/")) gh.callCounts.branchCommits--;
    return out;
  };
  const files: Record<string, string> = { "blueprint.yaml": "project: demo\nmain_branch: main\n" };
  for (const id of ids) files[`cells/${id}.yaml`] = cellYaml(id);
  gh.commit("main", files, "seed");
  const claims: Record<string, string> = {};
  for (const id of ids) {
    claims[id] = gh.commit(`cell/${id}`, { [`src/${id}.ts`]: "x" }, `claim(${id}): lock`);
    gh.commit(`cell/${id}`, { [`src/${id}.ts`]: "y" }, "cell: wip\n\nnext: go");
  }
  return { gh, claims, o: { ...opts, now: () => gh.clock } };
}

test("6 running cells, 20 polls with unchanged tips: no extra branchCommits or findPr calls", async () => {
  const { gh, claims, o } = runningGh(IDS6);
  const first = await buildPanelState(env, "o/r", { api: gh, opts: o });
  assert.equal(first.cells.filter((c) => c.sha.lock !== null).length, 6);
  assert.equal(first.cells.find((c) => c.id === "C-103")!.sha.lock, claims["C-103"].slice(0, 7));
  const bc = gh.callCount("branchCommits");
  const fp = gh.callCount("findPr");
  assert.equal(bc, 6);
  assert.equal(fp, 6);
  for (let i = 0; i < 20; i++) {
    gh.tick(1000);
    await buildPanelState(env, "o/r", { api: gh, opts: o });
  }
  assert.equal(gh.callCount("branchCommits"), bc);
  assert.equal(gh.callCount("findPr"), fp);
  // past the 60 s state cache the lock memo still answers; only the 20 s PR memo has run out
  gh.tick(70_000);
  await buildPanelState(env, "o/r", { api: gh, opts: o });
  assert.equal(gh.callCount("branchCommits"), bc);
  assert.equal(gh.callCount("findPr"), fp + 6);
});

test("a moved tip makes exactly one page-1 branchCommits call per moved cell", async () => {
  const { gh, claims, o } = runningGh(IDS6);
  await buildPanelState(env, "o/r", { api: gh, opts: o });
  const bc = gh.callCount("branchCommits");
  const fp = gh.callCount("findPr");
  gh.tick(1000);
  gh.commit("cell/C-101", { "src/C-101.ts": "z" }, "cell: wip\n\nnext: more");
  gh.commit("cell/C-104", { "src/C-104.ts": "z" }, "cell: wip\n\nnext: more");
  const s = await buildPanelState(env, "o/r", { api: gh, opts: o });
  assert.equal(gh.callCount("branchCommits") - bc, 2);
  assert.equal(gh.callCount("findPr") - fp, 0);
  assert.equal(s.cells.find((c) => c.id === "C-101")!.sha.lock, claims["C-101"].slice(0, 7));
  assert.equal(s.cells.find((c) => c.id === "C-104")!.lastCommit?.next, "more");
});

test("the per-cell GitHub fan-out runs at most 6 cells at a time", async () => {
  const ids = Array.from({ length: 12 }, (_, i) => `C-${200 + i}`);
  const { gh, o } = runningGh(ids);
  let live = 0;
  let peak = 0;
  const api = new Proxy(gh, {
    get(t, p, r) {
      if (p === "findPr") {
        return async (...a: unknown[]) => {
          live++;
          peak = Math.max(peak, live);
          await new Promise((res) => setTimeout(res, 5));
          live--;
          return (t as any).findPr(...a);
        };
      }
      return Reflect.get(t, p, r);
    },
  }) as unknown as GitHubApi;
  const s = await buildPanelState(env, "o/r", { api, opts: o });
  assert.equal(s.cells.length, 12);
  assert.equal(peak, 6);
});

test("a failing snapshot returns the earlier state with stale; a rate limit gets the rate limit reason", async () => {
  const { gh, o } = runningGh(IDS6);
  const first = await buildPanelState(env, "o/r", { api: gh, opts: o });
  assert.equal(first.stale, undefined);
  gh.tick(120_000);
  gh.failNext.snapshot = new ApiError("snapshot: 403 API rate limit exceeded", 403);
  const s = await buildPanelState(env, "o/r", { api: gh, opts: o });
  assert.deepEqual(s.stale, { reason: "GitHub is rate limiting the Worker; retrying", since: first.generatedAt });
  assert.equal(s.mainSha, first.mainSha);
  assert.equal(s.cells.length, first.cells.length);
  const ok = await buildPanelState(env, "o/r", { api: gh, opts: o });
  assert.equal(ok.stale, undefined);
  gh.failNext.snapshot = new ApiError("snapshot: 502 Bad Gateway", 502);
  const s2 = await buildPanelState(env, "o/r", { api: gh, opts: o });
  assert.equal(s2.stale?.since, ok.generatedAt);
  assert.ok(s2.stale && s2.stale.reason.length > 0 && !s2.stale.reason.includes("rate limiting"));
});

test("without an earlier state, or with one older than 10 minutes, the snapshot error is thrown", async () => {
  const { gh, o } = runningGh(IDS6);
  gh.failNext.snapshot = new ApiError("snapshot: 403 API rate limit exceeded", 403);
  await assert.rejects(buildPanelState(env, "o/r", { api: gh, opts: o }), (e: any) => e.status === 403);
  await buildPanelState(env, "o/r", { api: gh, opts: o });
  gh.tick(11 * 60_000);
  gh.failNext.snapshot = new ApiError("snapshot: 500 boom", 500);
  await assert.rejects(buildPanelState(env, "o/r", { api: gh, opts: o }), (e: any) => e.status === 500);
});

test("a GitHub rate limit answers 503 RATE_LIMITED with retry-after; other upstream failures stay 502", async () => {
  const e = { OAUTH_KV: liveKv(), GITHUB_TOKEN: "t", PANEL_TOKEN: "pw", ADMIN_TOKEN: "adm", ALLOWED_REPOS: "o/r" } as any;
  const get = async (err: Error) => {
    const api = {
      snapshot: async () => {
        throw err;
      },
    } as unknown as GitHubApi;
    const req = new Request("https://x.test/panel/api/state?repo=o/r", { headers: { cookie: `${COOKIE}=${await makeSession(e)}` } });
    return handlePanelRequest(req, e, {} as any, { api, opts });
  };
  const a = await get(new ApiError("snapshot: 403 API rate limit exceeded", 403));
  assert.equal(a!.status, 503);
  assert.deepEqual(await a!.json(), { error: "RATE_LIMITED", retry_after: 30 });
  assert.equal(a!.headers.get("retry-after"), "30");
  const b = await get(Object.assign(new ApiError("snapshot: 429 too many requests", 429), { retryAfter: 12 }));
  assert.equal(b!.status, 503);
  assert.deepEqual(await b!.json(), { error: "RATE_LIMITED", retry_after: 12 });
  assert.equal(b!.headers.get("retry-after"), "12");
  const c = await get(new ApiError("snapshot: 502 Bad Gateway", 502));
  assert.equal(c!.status, 502);
});
