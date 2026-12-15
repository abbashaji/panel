import { test } from "node:test";
import assert from "node:assert/strict";
import {
  acceptedTargets, blobSha, nextApprovalId, parseApproval, protectedTargets, serialiseApproval,
  type Approval,
} from "../src/approvals.ts";

const v1 = "1".repeat(40);
const v2 = "2".repeat(40);
const rec = (over: Partial<Approval> = {}): Approval => ({
  id: "A-0001", target: "decisions/D-001.md", blob: v1, kind: "decision",
  verdict: "approve", by: "owner", at: "2026-12-11T10:00:00Z", note: "", ...over,
});
const files = { "decisions/D-001.md": v1 };
const later = { id: "A-0002", at: "2026-12-11T11:00:00Z" };

test("blob sha matches git", async () => {
  assert.equal(await blobSha(""), "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391");
  assert.equal(await blobSha("hello\n"), "ce013625030ba8dba906f756967f9e9ca394464a");
});

test("record round trip keeps text types", () => {
  const a = rec({ note: "yes: no\nsecond line" });
  assert.deepEqual(parseApproval(serialiseApproval(a)), { approval: a, errors: [] });
});

test("bad records are rejected", () => {
  for (const over of [{ verdict: "ok" as any }, { blob: "abc" }, { id: "7" }, { by: "" }, { at: "soon" }]) {
    assert.equal(parseApproval(serialiseApproval(rec(over))).approval, null);
  }
  assert.equal(parseApproval("- a\n").approval, null);
});

test("approve accepts", () => assert.deepEqual(acceptedTargets(files, [rec()]), ["decisions/D-001.md"]));

test("a changed file stops being accepted", () => {
  assert.deepEqual(acceptedTargets({ "decisions/D-001.md": v2 }, [rec()]), []);
});

test("a later reject or change wins", () => {
  for (const verdict of ["reject", "change"] as const) {
    assert.deepEqual(acceptedTargets(files, [rec({ ...later, verdict }), rec()]), []);
  }
});

test("a later approve wins over a reject", () => {
  assert.equal(acceptedTargets(files, [rec({ verdict: "reject" }), rec(later)]).length, 1);
});

test("the higher id breaks a time tie", () => {
  assert.deepEqual(acceptedTargets(files, [rec(), rec({ id: "A-0002", verdict: "reject" })]), []);
});

test("a non-approver is ignored", () => {
  assert.deepEqual(acceptedTargets(files, [rec({ by: "mallory" })]), []);
  assert.equal(acceptedTargets(files, [rec(), rec({ ...later, by: "mallory", verdict: "reject" })]).length, 1);
});

test("listed approvers replace the default", () => {
  assert.equal(acceptedTargets(files, [rec({ by: "sara" })], ["sara"]).length, 1);
  assert.deepEqual(acceptedTargets(files, [rec()], ["sara"]), []);
});

test("id allocation", () => {
  assert.equal(nextApprovalId([]), "A-0001");
  assert.equal(nextApprovalId(["A-0002", "approvals/A-0009.yaml"]), "A-0010");
  assert.equal(nextApprovalId(["A-9999"]), "A-10000");
});

test("protected targets are the approved ones plus approvals/", () => {
  const all = [rec(), rec(later), rec({ target: "intents/I-001.md", verdict: "reject" })];
  assert.deepEqual(protectedTargets(all), ["decisions/D-001.md", "approvals/"]);
  assert.deepEqual(protectedTargets([]), ["approvals/"]);
});
