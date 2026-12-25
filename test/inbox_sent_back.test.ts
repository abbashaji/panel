import { test } from "node:test";
import assert from "node:assert/strict";
import { blobSha, serialiseApproval } from "../src/approvals.ts";
import { KIT_FILES } from "../src/kit.ts";
import { ownerViewOf } from "../src/panel/owner_view.ts";
import { dueText, waitingCount } from "../web/src/inbox/plan_model.ts";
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
type Verdict = "approve" | "reject" | "change";

/** The inbox of one intent, with verdicts recorded in order against `judged`. */
async function view(verdicts: [Verdict, string][], judged = INTENT, by = "owner") {
  const fake = new Fake();
  const files: Record<string, string> = { "blueprint.yaml": KIT_FILES["blueprint.yaml"] as string, "intents/I-001.md": INTENT };
  let n = 0;
  for (const [verdict, note] of verdicts) {
    const id = `A-000${++n}`;
    files[`approvals/${id}.yaml`] = serialiseApproval({ id, target: "intents/I-001.md", blob: await blobSha(judged), kind: "intent", verdict, by, at: `2026-10-30T09:0${n}:00Z`, note });
  }
  fake.commit("main", files, "setup");
  return (await ownerViewOf(fake, "o/r", "main", files["blueprint.yaml"], {})).inbox!;
}

const itemOf = async (...args: Parameters<typeof view>) => (await view(...args)).artifacts!.intent[0];

test("reject and change are sent back with the note and are not counted", async () => {
  for (const verdict of ["reject", "change"] as const) {
    const inbox = await view([[verdict, "why"]]);
    assert.deepEqual(inbox.artifacts!.intent[0].sentBack, { verdict, note: "why" });
    // Genesis due is counted on its own, so only the artifacts are counted here.
    assert.equal(waitingCount({ artifacts: inbox.artifacts }), 0);
  }
});

test("the newest approver verdict wins", async () => {
  assert.deepEqual((await itemOf([["reject", "first"], ["change", "second"]])).sentBack, { verdict: "change", note: "second" });
});

test("a changed file, or a verdict by a non-approver, leaves the item waiting", async () => {
  const changed = await view([["reject", "no"]], INTENT + "older\n");
  assert.equal(changed.artifacts!.intent[0].sentBack, undefined);
  assert.equal(waitingCount(changed), 1);
  assert.equal((await itemOf([["reject", "no"]], INTENT, "stranger")).sentBack, undefined);
});

test("plan due says when a plan is already being written or needs you", () => {
  const due = { intent: "I-001", reason: "no_plan" as const };
  const row = (state: "writing" | "needs_you") => [{ id: "W-001", intent: "I-001", state, cells: [], merged: 0 }];
  assert.match(dueText(due, row("writing")), /being written/);
  assert.match(dueText(due, row("needs_you")), /needs you/);
  assert.match(dueText(due, []), /has no plan yet/);
});
