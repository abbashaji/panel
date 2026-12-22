import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import type { GitHubApi, Snapshot } from "../src/api.ts";
import { clearPlanCache } from "../src/common.ts";
import { buildPanelState, clearPanelCache } from "../src/panel/state.ts";

const NOW = Date.parse("2026-11-04T12:00:00Z");
const opts = { mainBranch: "main", historyPages: 0, now: () => NOW, sleep: async () => {}, uuid: () => "u" };
const env = { OAUTH_KV: { get: async () => null }, GITHUB_TOKEN: "t" } as any;

function snapshot(cellFiles: Record<string, string>): Snapshot {
  return {
    mainOid: "a".repeat(40), mainTreeOid: "b".repeat(40), cellFiles,
    blueprint: "project: demo\nmain_branch: main\n", branches: {}, subjects: [], historyComplete: true,
  };
}

function fakeApi(snap: Snapshot): GitHubApi {
  return {
    snapshot: async () => snap,
    branchCommits: async () => [],
    findPr: async () => null,
    activeRuns: async () => [],
  } as unknown as GitHubApi;
}

beforeEach(() => {
  clearPlanCache();
  clearPanelCache();
});

test("a repository with no cells yet gives an empty state", async () => {
  const s = await buildPanelState(env, "o/r", { api: fakeApi(snapshot({ ".gitkeep": "" })), opts });
  assert.deepEqual(s.cells, []);
  assert.equal(s.project, "demo");
  assert.equal(s.bottleneck, null);
});

test("another plan error still throws INVALID_PLAN", async () => {
  const snap = snapshot({ "C-001.yaml": "id: C-001\ntitle: broken\nafter: [C-999]\n" });
  await assert.rejects(buildPanelState(env, "o/r", { api: fakeApi(snap), opts }), /INVALID_PLAN/);
});
