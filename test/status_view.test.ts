import test from "node:test";
import assert from "node:assert/strict";
import { blobSha } from "../src/approvals.ts";
import type { Approval } from "../src/approvals.ts";
import { statusView, treeFiles } from "../src/status_view.ts";

const D1 = `---
id: D-001
kind: decision
title: First
rule: Use TypeScript.
---
`;
const D2 = `---
id: D-002
kind: decision
title: Second
rule: Use TypeScript with type stripping.
supersedes: D-001
---
`;
const D3 = `---
id: D-003
kind: decision
title: Third
rule: Not accepted yet.
---
`;
const I1 = `---
id: I-001
kind: intent
title: Idea
---
`;
const I2 = `---
id: I-002
kind: intent
title: Other idea
---
`;

function approval(n: number, target: string, blob: string, verdict = "approve"): Approval {
  return {
    id: `A-${String(n).padStart(4, "0")}`,
    target,
    blob,
    kind: "x",
    verdict: verdict as Approval["verdict"],
    by: "owner",
    at: `2026-12-15T10:0${n}:00Z`,
    note: "",
  };
}

const CONTENTS: Record<string, string> = {
  "decisions/D-001.md": D1,
  "decisions/D-002.md": D2,
  "decisions/D-003.md": D3,
  "intents/I-001.md": I1,
  "intents/I-002.md": I2,
};

async function fixture() {
  const tree: Record<string, string> = {};
  for (const [p, c] of Object.entries(CONTENTS)) tree[p] = await blobSha(c);
  const other = [
    "cells/C-001.yaml",
    "cells/C-002.yaml",
    "cells/C-003.yaml",
    "cells/C-004.yaml",
    "cells/C-009.yaml",
    "proposals/wave-a/PROPOSAL.md",
    "proposals/wave-a/C-001.yaml",
    "proposals/wave-a/C-002.yaml",
    "proposals/wave-b/PROPOSAL.md",
    "proposals/wave-b/C-005.yaml",
    "proposals/wave-b/C-006.yaml",
    "proposals/wave-c/PROPOSAL.md",
    "proposals/wave-c/C-004.yaml",
    "proposals/wave-c/C-007.yaml",
    "README.md",
  ];
  for (const p of other) tree[p] = "0".repeat(40);
  const approvals = [
    approval(1, "intents/I-001.md", tree["intents/I-001.md"]),
    approval(2, "decisions/D-001.md", tree["decisions/D-001.md"]),
    approval(3, "decisions/D-002.md", tree["decisions/D-002.md"]),
    approval(4, "intents/I-002.md", "1".repeat(40)),
  ];
  return { tree, approvals };
}

const STATES = { "C-001": "merged", "C-002": "merged", "C-003": "ready", "C-004": "running" };

test("counts cells by state, with unknown for cells that have no state", async () => {
  const { tree, approvals } = await fixture();
  const view = statusView(tree, STATES, approvals);
  assert.equal(view.cells.total, 5);
  assert.deepEqual(view.cells.by_state, { merged: 2, ready: 1, running: 1, unknown: 1 });
});

test("proposals are proposed, published or partial by the cell ids in cells/", async () => {
  const { tree, approvals } = await fixture();
  const { proposals } = statusView(tree, STATES, approvals);
  assert.deepEqual(proposals.waves, [
    { wave: "wave-a", status: "published" },
    { wave: "wave-b", status: "proposed" },
    { wave: "wave-c", status: "partial" },
  ]);
  assert.deepEqual([proposals.total, proposals.proposed, proposals.published, proposals.partial], [3, 1, 1, 1]);
});

test("artifacts are accepted only for the approved blob", async () => {
  const { tree, approvals } = await fixture();
  const { artifacts } = statusView(tree, STATES, approvals);
  assert.equal(artifacts.total, 5);
  assert.equal(artifacts.accepted, 3);
  assert.equal(artifacts.proposed, 2);
  assert.deepEqual(artifacts.by_kind, {
    intent: { proposed: 1, accepted: 1 },
    plan: { proposed: 0, accepted: 0 },
    decision: { proposed: 1, accepted: 2 },
  });
});

test("a newer change verdict withdraws acceptance", async () => {
  const { tree, approvals } = await fixture();
  approvals.push(approval(5, "intents/I-001.md", tree["intents/I-001.md"], "change"));
  assert.equal(statusView(tree, STATES, approvals).artifacts.accepted, 2);
});

test("decisions in force come from accepted decisions and honour supersedes", async () => {
  const { tree, approvals } = await fixture();
  const view = statusView(tree, STATES, approvals, { contents: CONTENTS });
  assert.deepEqual(view.decisions_in_force, [{ id: "D-002", rule: "Use TypeScript with type stripping." }]);
  assert.deepEqual(view.decisions_unread, []);
});

test("accepted decisions without text are reported as unread, not guessed", async () => {
  const { tree, approvals } = await fixture();
  const view = statusView(tree, STATES, approvals, { contents: { "decisions/D-002.md": D2 } });
  assert.deepEqual(view.decisions_in_force, [{ id: "D-002", rule: "Use TypeScript with type stripping." }]);
  assert.deepEqual(view.decisions_unread, ["decisions/D-001.md"]);
});

test("the pending gate count is passed through and defaults to zero", async () => {
  const { tree, approvals } = await fixture();
  assert.equal(statusView(tree, STATES, approvals).pending_gate, 0);
  assert.equal(statusView(tree, STATES, approvals, { pendingGate: 4 }).pending_gate, 4);
});

test("an empty repository gives zero counts", () => {
  const view = statusView({}, {}, []);
  assert.deepEqual(view.cells, { total: 0, by_state: {} });
  assert.deepEqual(view.proposals, { total: 0, proposed: 0, published: 0, partial: 0, waves: [] });
  assert.equal(view.artifacts.total, 0);
  assert.deepEqual(view.decisions_in_force, []);
});

test("treeFiles keeps blobs only", () => {
  const files = treeFiles([
    { path: "a.md", sha: "1".repeat(40), type: "blob" },
    { path: "docs", sha: "2".repeat(40), type: "tree" },
  ]);
  assert.deepEqual(files, { "a.md": "1".repeat(40) });
});
