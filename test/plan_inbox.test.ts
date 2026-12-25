import { test } from "node:test";
import assert from "node:assert/strict";
import { blobSha, serialiseApproval } from "../src/approvals.ts";
import { KIT_FILES } from "../src/kit.ts";
import { ownerViewOf } from "../src/panel/owner_view.ts";
import { canApprove, dueText, planSteps, visible } from "../web/src/inbox/plan_model.ts";
import { FakeGitHub } from "./fakegh.ts";

class Fake extends FakeGitHub {
  async listTree(_repo: string, ref: string): Promise<any> {
    const head = this.refs.get(ref)!;
    const files = this.trees.get(this.commits.get(head)!.tree)!;
    const entries = [];
    for (const [path, c] of Object.entries(files)) entries.push({ path, sha: await blobSha(c), type: "blob" });
    return { head, entries };
  }
}

const INTENT = "---\nid: I-001\nkind: intent\ntitle: A thing\n---\nDo a thing.\n";
const LONG = `node --test ${"x".repeat(400)}.test.ts`;
const PLAN = `id: W-001\nkind: plan\nintent: I-001\ncontinues: true\nassumes: []\ncells:\n  - id: C-002\n    title: First\n    allowed_paths: [src/a.ts, src/b.ts]\n    acceptance:\n      - cmd: ${LONG}\n  - id: C-003\n    title: Second\n    after: [C-002]\n    allowed_paths: [src/c.ts]\n    acceptance:\n      - cmd: npm test\n`;

async function view(plan: string | null, verdict?: "approve" | "reject", states: Record<string, string> = {}, extra: Record<string, string> = {}) {
  const fake = new Fake();
  const record = async (id: string, target: string, text: string, kind: string, v: "approve" | "reject") =>
    serialiseApproval({ id, target, blob: await blobSha(text), kind, verdict: v, by: "owner", at: "2026-10-30T09:00:00Z", note: v === "approve" ? "" : "no" });
  const files: Record<string, string> = {
    ...extra,
    "blueprint.yaml": KIT_FILES["blueprint.yaml"] as string,
    "intents/I-001.md": INTENT,
    "approvals/A-0001.yaml": await record("A-0001", "intents/I-001.md", INTENT, "intent", "approve"),
  };
  if (plan !== null) files["plans/W-001.yaml"] = plan;
  if (plan !== null && verdict) files["approvals/A-0002.yaml"] = await record("A-0002", "plans/W-001.yaml", plan, "plan", verdict);
  fake.commit("main", files, "setup");
  return (await ownerViewOf(fake, "o/r", "main", files["blueprint.yaml"], states)).inbox;
}

test("a proposed plan carries every cell, path and command in full", async () => {
  const item = (await view(PLAN))!.artifacts!.plan[0];
  assert.deepEqual(item.plan!.cells, [
    { id: "C-002", title: "First", dependencies: [], allowed_paths: ["src/a.ts", "src/b.ts"], commands: [LONG] },
    { id: "C-003", title: "Second", dependencies: ["C-002"], allowed_paths: ["src/c.ts"], commands: ["npm test"] },
  ]);
  assert.equal(canApprove("plan", item), true);
  assert.deepEqual(planSteps(item.plan!.cells).map((s) => s.map((c) => c.id)), [["C-002"], ["C-003"]]);
});

test("a plan that cannot be read in full cannot be approved", async () => {
  for (const bad of ["id: [", PLAN.replace("cmd: npm test", "run: npm test")]) {
    const item = (await view(bad))!.artifacts!.plan[0];
    assert.equal(item.plan, undefined);
    assert.equal(canApprove("plan", item), false);
  }
  assert.equal(canApprove("intent", { path: "intents/I-002.md", blob: "a", id: "I-002" }), true);
});

test("plan due: no plan, rejected plan, next wave", async () => {
  assert.deepEqual((await view(null))!.plan_due, [{ intent: "I-001", reason: "no_plan", plan: "W-001" }]);
  assert.deepEqual((await view(PLAN, "reject"))!.plan_due, [{ intent: "I-001", reason: "rejected", plan: "W-002" }]);
  assert.equal((await view(PLAN))?.plan_due, undefined);
  assert.equal((await view(PLAN, "approve", { "C-002": "done" }))?.plan_due, undefined);
  const due = (await view(PLAN, "approve", { "C-002": "done", "C-003": "done" }))!.plan_due!;
  assert.deepEqual(due, [{ intent: "I-001", reason: "next_wave", after: "W-001", plan: "W-002" }]);
  assert.match(dueText(due[0]), /W-001 is merged/);
});

test("plan due: a superseded cell counts once its replacement is merged", async () => {
  const cells = { "cells/C-003.yaml": "id: C-003\n", "cells/C-004.yaml": "id: C-004\nsupersedes: [C-003]\n" };
  const states = { "C-002": "done", "C-003": "waiting" };
  assert.equal((await view(PLAN, "approve", { ...states, "C-004": "ready" }, cells))?.plan_due, undefined);
  const due = (await view(PLAN, "approve", { ...states, "C-004": "done" }, cells))!.plan_due;
  assert.deepEqual(due, [{ intent: "I-001", reason: "next_wave", after: "W-001", plan: "W-002" }]);
});

test("hidden characters are shown", () => {
  assert.equal(visible("a\u202eb"), "a\\u202eb");
});
