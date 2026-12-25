import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { blobSha, serialiseApproval } from "../src/approvals.ts";
import { clearPlanCache } from "../src/common.ts";
import { KIT_FILES } from "../src/kit.ts";
import { ownerViewOf } from "../src/panel/owner_view.ts";
import { buildPanelState, clearPanelCache } from "../src/panel/state.ts";
import { FakeGitHub } from "./fakegh.ts";

const NOW = Date.parse("2026-11-04T12:00:00Z");
const BLUEPRINT = KIT_FILES["blueprint.yaml"] as string;
const intent = (id: string) => `---\nid: ${id}\nkind: intent\ntitle: A thing\n---\nDo a thing.\n`;
const PLAN = `id: W-001\nkind: plan\nintent: I-001\ncontinues: false\nassumes: []\ncells:\n  - id: C-002\n    title: First\n    allowed_paths: [src/a.ts]\n    acceptance:\n      - cmd: npm test\n  - id: C-003\n    title: Second\n    allowed_paths: [src/c.ts]\n    acceptance:\n      - cmd: npm test\n`;

class Fake extends FakeGitHub {
  async listTree(_repo: string, ref: string): Promise<any> {
    const head = this.refs.get(ref)!;
    const files = this.trees.get(this.commits.get(head)!.tree)!;
    const entries = [];
    for (const [path, c] of Object.entries(files)) entries.push({ path, sha: await blobSha(c), type: "blob" });
    return { head, entries };
  }
}

interface Setup {
  plan?: boolean;
  verdict?: "approve" | "reject";
  states?: Record<string, string>;
  extra?: Record<string, string>;
  intents?: string[];
  tip?: { message: string; minutesAgo: number };
}

async function setup(s: Setup) {
  const fake = new Fake();
  const files: Record<string, string> = { ...(s.extra ?? {}), "blueprint.yaml": BLUEPRINT };
  let n = 0;
  const record = async (target: string, kind: string, verdict: "approve" | "reject") => {
    const id = `A-000${++n}`;
    files[`approvals/${id}.yaml`] = serialiseApproval({
      id, target, blob: await blobSha(files[target]), kind, verdict, by: "owner", at: "2026-10-30T09:00:00Z",
      note: verdict === "approve" ? "" : "too big",
    });
  };
  for (const id of s.intents ?? ["I-001"]) {
    files[`intents/${id}.md`] = intent(id);
    await record(`intents/${id}.md`, "intent", "approve");
  }
  if (s.plan) files["plans/W-001.yaml"] = PLAN;
  if (s.verdict) await record("plans/W-001.yaml", "plan", s.verdict);
  fake.commit("main", files, "setup");
  // A real branch in the fake, so its commit date comes from the fake clock.
  let now = NOW;
  if (s.tip) {
    fake.commit("plan/W-001", { "plan.txt": "x" }, s.tip.message);
    now = fake.clock + s.tip.minutesAgo * 60_000;
  }
  const reads: string[] = [];
  const original = (fake as any).branchCommits.bind(fake);
  (fake as any).branchCommits = async (repo: string, branch: string, ...rest: unknown[]) => {
    if (branch.startsWith("plan/")) reads.push(branch);
    return original(repo, branch, ...rest);
  };
  return { fake, reads, now };
}

async function rows(s: Setup) {
  const { fake, now } = await setup(s);
  const view = await ownerViewOf(fake, "o/r", "main", BLUEPRINT, s.states ?? {}, { now, leaseMinutes: 60 });
  return view.plans;
}

const due = { id: "W-001", intent: "I-001", state: "due", cells: [], merged: 0 };
const planned = { id: "W-001", intent: "I-001", cells: ["C-002", "C-003"] };

beforeEach(() => {
  clearPlanCache();
  clearPanelCache();
});

test("no intents and no plans: no rows", async () => {
  assert.equal(await rows({ intents: [] }), undefined);
});

test("only the first due intent gets a row, and no other branch is read", async () => {
  const { fake, reads } = await setup({ intents: ["I-001", "I-002"] });
  const view = await ownerViewOf(fake, "o/r", "main", BLUEPRINT, {}, { now: NOW, leaseMinutes: 60 });
  assert.deepEqual(view.plans, [due]);
  assert.ok(reads.length <= 1 && reads.every((b) => b === "plan/W-001"));
});

test("the plan branch tip: writing, expired, needs_you", async () => {
  const claim = "claim(W-001): planner";
  assert.deepEqual(await rows({ tip: { message: claim, minutesAgo: 5 } }), [{ ...due, state: "writing" }]);
  assert.deepEqual(await rows({ tip: { message: claim, minutesAgo: 600 } }), [due]);
  assert.deepEqual(await rows({ tip: { message: "feedback(W-001): Which database?", minutesAgo: 600 } }), [
    { ...due, state: "needs_you", question: "Which database?" },
  ]);
});

test("a plan on main: waiting, sent_back, building, done", async () => {
  assert.deepEqual(await rows({ plan: true }), [{ ...planned, state: "waiting", merged: 0 }]);
  assert.deepEqual(await rows({ plan: true, verdict: "reject" }), [
    { ...planned, state: "sent_back", merged: 0, note: "too big" },
    { ...due, id: "W-002" },
  ]);
  assert.deepEqual(await rows({ plan: true, verdict: "approve", states: { "C-002": "done" } }), [
    { ...planned, state: "building", merged: 1 },
  ]);
  assert.deepEqual(await rows({ plan: true, verdict: "approve", states: { "C-002": "done", "C-003": "done" } }), [
    { ...planned, state: "done", merged: 2 },
  ]);
});

test("a superseded cell counts once its replacement is merged", async () => {
  const extra = { "cells/C-003.yaml": "id: C-003\n", "cells/C-004.yaml": "id: C-004\nsupersedes: [C-003]\n" };
  const states = { "C-002": "done", "C-003": "waiting", "C-004": "done" };
  assert.deepEqual(await rows({ plan: true, verdict: "approve", states, extra }), [{ ...planned, state: "done", merged: 2 }]);
});

test("a repository with no cells lists plans and counts none", async () => {
  const { fake } = await setup({ plan: true });
  (fake as any).snapshot = async () => ({
    mainOid: "a".repeat(40), mainTreeOid: "b".repeat(40), cellFiles: {}, blueprint: BLUEPRINT,
    branches: {}, subjects: [], historyComplete: true,
  });
  const env = { OAUTH_KV: { get: async () => null }, GITHUB_TOKEN: "t" } as any;
  const opts = { mainBranch: "main", historyPages: 0, now: () => NOW, sleep: async () => {}, uuid: () => "u" };
  const state = await buildPanelState(env, "o/r", { api: fake as any, opts });
  assert.deepEqual(state.cells, []);
  assert.equal(state.counts.waiting, 0);
  assert.deepEqual(state.plans, [{ ...planned, state: "waiting", merged: 0 }]);
});
