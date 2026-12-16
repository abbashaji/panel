import test from "node:test";
import assert from "node:assert/strict";
import { blobSha, parseApproval } from "../src/approvals.ts";
import { approveArtifact } from "../src/owner_actions.ts";
import type { OwnerActionsClient } from "../src/owner_actions.ts";

const HEAD = "a".repeat(40);
const now = () => new Date("2026-12-16T10:00:00Z");

const DECISION = `---
id: D-001
kind: decision
title: One engine
rule: The gate is TypeScript only.
---
Body.
`;
const PLAN = `id: W-001
kind: plan
title: Wave
`;
const RELEASE = `---
id: R-001
kind: release
title: First release
---
`;

function mock(initial: Record<string, string>, refuse = false) {
  const files: Record<string, string> = { ...initial };
  const commits: { files: { path: string; content: string }[]; message: string; parent: string }[] = [];
  const client: OwnerActionsClient = {
    async readFile(path) {
      return Object.prototype.hasOwnProperty.call(files, path) ? files[path] : null;
    },
    async listTree() {
      const entries = Object.keys(files).map((path) => ({ path, sha: "0".repeat(40), type: "blob" as const }));
      return { head: HEAD, entries };
    },
    async commitFiles(list, message, parent) {
      if (refuse) throw new Error("main moved");
      commits.push({ files: list, message, parent });
      for (const f of list) files[f.path] = f.content;
      return { sha: "b".repeat(40) };
    },
  };
  return { client, commits };
}

async function ask(files: Record<string, string>, target: string, extra: Record<string, unknown> = {}, refuse = false) {
  const m = mock(files, refuse);
  const request = { target, blob: await blobSha(files[target] ?? ""), verdict: "approve", by: "owner", note: "", ...extra };
  const result = await approveArtifact(m.client, request, { now });
  return { result, commits: m.commits };
}

async function refused(code: string, files: Record<string, string>, target: string, extra: Record<string, unknown> = {}) {
  const { result, commits } = await ask(files, target, extra);
  assert.equal(result.ok, false);
  assert.equal(result.ok ? "" : result.code, code);
  assert.equal(commits.length, 0);
}

test("approve commits one approval record for the exact blob", async () => {
  const { result, commits } = await ask({ "decisions/D-001.md": DECISION }, "decisions/D-001.md", { note: " fine " });
  assert.ok(result.ok);
  assert.equal(result.path, "approvals/A-0001.yaml");
  assert.equal(result.commit, "b".repeat(40));
  assert.equal(commits.length, 1);
  assert.equal(commits[0].parent, HEAD);
  assert.deepEqual(commits[0].files.map((f) => f.path), ["approvals/A-0001.yaml"]);
  const parsed = parseApproval(commits[0].files[0].content);
  assert.deepEqual(parsed.errors, []);
  assert.deepEqual(parsed.approval, result.approval);
  assert.equal(result.approval.blob, await blobSha(DECISION));
  assert.equal(result.approval.kind, "decision");
  assert.equal(result.approval.at, "2026-12-16T10:00:00.000Z");
  assert.equal(result.approval.note, "fine");
});

test("the approval id follows the highest existing one", async () => {
  const files = { "decisions/D-001.md": DECISION, "approvals/A-0002.yaml": "x" };
  const { result } = await ask(files, "decisions/D-001.md");
  assert.ok(result.ok);
  assert.equal(result.approval.id, "A-0003");
});

test("reject and change are recorded with their note", async () => {
  const { result } = await ask({ "decisions/D-001.md": DECISION }, "decisions/D-001.md", {
    verdict: "reject",
    note: "needs work",
  });
  assert.ok(result.ok);
  assert.equal(result.approval.verdict, "reject");
  assert.equal(result.approval.note, "needs work");
});

test("refuses when the blob no longer matches main", async () => {
  await refused("blob_mismatch", { "decisions/D-001.md": DECISION }, "decisions/D-001.md", { blob: "f".repeat(40) });
});

test("refuses a missing target", async () => {
  await refused("not_found", {}, "decisions/D-009.md");
});

test("refuses a path outside the registered kinds", async () => {
  await refused("unregistered_kind", { "notes/N-001.md": DECISION }, "notes/N-001.md");
});

test("plan approval stays with the proposals publish", async () => {
  await refused("use_publish", { "plans/W-001.yaml": PLAN }, "plans/W-001.yaml");
});

test("refuses an artifact that does not validate", async () => {
  const noRule = DECISION.replace("rule: The gate is TypeScript only.\n", "");
  await refused("invalid_artifact", { "decisions/D-001.md": noRule }, "decisions/D-001.md");
});

test("refuses someone who is not an approver", async () => {
  await refused("not_approver", { "decisions/D-001.md": DECISION }, "decisions/D-001.md", { by: "mallory" });
});

test("refuses malformed requests", async () => {
  const files = { "decisions/D-001.md": DECISION };
  await refused("bad_request", files, "decisions/D-001.md", { verdict: "maybe" });
  await refused("bad_request", files, "decisions/D-001.md", { blob: "xyz" });
  await refused("bad_request", files, "decisions/D-001.md", { by: " " });
  await refused("bad_request", files, "../decisions/D-001.md");
  await refused("bad_request", { "approvals/A-0001.yaml": "x" }, "approvals/A-0001.yaml");
});

test("approvers come from blueprint.yaml when it lists them", async () => {
  const both = { "blueprint.yaml": "approvers:\n  - owner\n  - sam\n", "decisions/D-001.md": DECISION };
  assert.ok((await ask(both, "decisions/D-001.md", { by: "sam" })).result.ok);
  const onlySam = { "blueprint.yaml": "approvers:\n  - sam\n", "decisions/D-001.md": DECISION };
  await refused("not_approver", onlySam, "decisions/D-001.md");
});

test("a kind registered in blueprint.yaml can be approved", async () => {
  const files = {
    "blueprint.yaml": "artifact_kinds:\n  release:\n    dir: releases\n    id: R\n",
    "releases/R-001.md": RELEASE,
  };
  const { result } = await ask(files, "releases/R-001.md");
  assert.ok(result.ok);
  assert.equal(result.approval.kind, "release");
});

test("a broken blueprint.yaml refuses instead of guessing the kinds", async () => {
  await refused("bad_config", { "blueprint.yaml": "artifact_kinds: nope\n", "decisions/D-001.md": DECISION }, "decisions/D-001.md");
});

test("a refused commit is reported and nothing is written", async () => {
  const { result, commits } = await ask({ "decisions/D-001.md": DECISION }, "decisions/D-001.md", {}, true);
  assert.equal(result.ok, false);
  assert.equal(result.ok ? "" : result.code, "commit_refused");
  assert.equal(commits.length, 0);
});
