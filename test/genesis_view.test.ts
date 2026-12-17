import { test } from "node:test";
import assert from "node:assert/strict";
import { blobSha, serialiseApproval } from "../src/approvals.ts";
import { KIT_FILES } from "../src/kit.ts";
import { ownerViewOf } from "../src/panel/owner_view.ts";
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

async function view(verdict?: "approve" | "reject", states: Record<string, string> = {}, withIntent = true) {
  const fake = new Fake();
  const files: Record<string, string> = { "blueprint.yaml": KIT_FILES["blueprint.yaml"] as string };
  if (withIntent) files["intents/I-001.md"] = INTENT;
  if (withIntent && verdict) {
    files["approvals/A-0001.yaml"] = serialiseApproval({
      id: "A-0001",
      target: "intents/I-001.md",
      blob: await blobSha(INTENT),
      kind: "intent",
      verdict,
      by: "owner",
      at: "2026-10-30T09:00:00Z",
      note: verdict === "approve" ? "" : "too vague",
    });
  }
  fake.commit("main", files, "setup");
  return (await ownerViewOf(fake, "o/r", "main", files["blueprint.yaml"], states)).inbox;
}

test("no intent and no cells: genesis is due as I-001", async () => {
  assert.deepEqual((await view(undefined, {}, false))?.genesis_due, { intentId: "I-001" });
});

test("a proposed intent shows in the inbox and genesis is not due", async () => {
  const inbox = (await view())!;
  assert.equal(inbox.genesis_due, undefined);
  assert.equal(inbox.artifacts!.intent[0].id, "I-001");
});

test("a rejected intent makes genesis due again with its note", async () => {
  assert.deepEqual((await view("reject"))!.genesis_due, { intentId: "I-002", rejectNote: "too vague" });
});

test("an accepted intent or an existing cell ends genesis due", async () => {
  assert.equal((await view("approve"))?.genesis_due, undefined);
  assert.equal((await view("reject", { "C-001": "done" }))?.genesis_due, undefined);
});
