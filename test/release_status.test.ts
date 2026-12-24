import assert from "node:assert/strict";
import { test } from "node:test";
import type { CompareResult, GitHubApi } from "../src/api.ts";
import { releaseStatus } from "../src/panel/release_status.ts";
import type { PanelEnv } from "../src/panel/types.ts";

const REPO = "acme/panel";

function envWith(vars: Record<string, string> = {}): PanelEnv {
  return { ALLOWED_REPOS: REPO, BUILD_REPO: REPO, BUILD_COMMIT: "abc1234", ...vars } as unknown as PanelEnv;
}

/** compare() answers by base; a missing base throws like GitHub does. */
function fakeApi(answers: Record<string, CompareResult>, calls: string[] = []): GitHubApi {
  return {
    compare: async (repo: string, base: string, head: string) => {
      calls.push(`${repo} ${base}...${head}`);
      const a = answers[base];
      if (!a) throw new Error("secret GitHub error text");
      return a;
    },
  } as unknown as GitHubApi;
}

const cmp = (ahead: number, behind: number, files: string[] = []): CompareResult => ({ ahead, behind, files });

test("reports main and gate distances", async () => {
  const calls: string[] = [];
  const api = fakeApi({ abc1234: cmp(3, 1), gate: cmp(2, 0, ["README.md", "engine/run.ts"]) }, calls);
  const s = await releaseStatus(envWith(), api);
  assert.equal(s.build.commit, "abc1234");
  assert.deepEqual(s.main, { ahead: 3, commits_behind_deploy: 1 });
  assert.deepEqual(s.gate, { ahead: 2, files_changed: true });
  assert.deepEqual(calls.sort(), [`${REPO} abc1234...main`, `${REPO} gate...main`]);
});

test("files_changed is true for each listed gate file", async () => {
  for (const f of ["src/plan.ts", "src/approvals.ts", "src/artifacts.ts", "src/genesis.ts", "src/plan_bundle.ts", "src/proposals.ts", "package.json"]) {
    const s = await releaseStatus(envWith(), fakeApi({ gate: cmp(1, 0, [f]) }));
    assert.equal(s.gate?.files_changed, true, f);
  }
});

test("files_changed is false for other files", async () => {
  const s = await releaseStatus(envWith(), fakeApi({ gate: cmp(1, 0, ["src/panel/router.ts", "web/package.json"]) }));
  assert.deepEqual(s.gate, { ahead: 1, files_changed: false });
});

test("no build commit: main is null, gate is still read", async () => {
  const s = await releaseStatus(envWith({ BUILD_COMMIT: "" }), fakeApi({ gate: cmp(0, 0) }));
  assert.equal(s.main, null);
  assert.deepEqual(s.gate, { ahead: 0, files_changed: false });
});

test("no build repo or repo not allowed: both null without a GitHub call", async () => {
  const cases: Record<string, string>[] = [{ BUILD_REPO: "", DEFAULT_REPO: REPO }, { BUILD_REPO: "other/repo" }];
  for (const vars of cases) {
    const calls: string[] = [];
    const s = await releaseStatus(envWith(vars), fakeApi({}, calls));
    assert.equal(s.main, null);
    assert.equal(s.gate, null);
    assert.deepEqual(calls, []);
  }
});

test("a GitHub error nulls only that part and its text is not passed on", async () => {
  const noGate = await releaseStatus(envWith(), fakeApi({ abc1234: cmp(1, 0) }));
  assert.equal(noGate.gate, null);
  assert.deepEqual(noGate.main, { ahead: 1, commits_behind_deploy: 0 });
  const noMain = await releaseStatus(envWith(), fakeApi({ gate: cmp(1, 0) }));
  assert.equal(noMain.main, null);
  assert.doesNotMatch(JSON.stringify([noGate, noMain]), /secret/);
});

test("no api and no token: both null", async () => {
  const s = await releaseStatus(envWith());
  assert.equal(s.main, null);
  assert.equal(s.gate, null);
});
