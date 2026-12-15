import { test } from "node:test";
import assert from "node:assert/strict";
import { artifactKinds, decisionsInForce, parseFrontMatter, validateArtifact } from "../src/artifacts.ts";

const { kinds } = artifactKinds({});
const md = (fields: Record<string, string>) =>
  `---\n${Object.entries(fields).map(([k, v]) => `${k}: ${v}`).join("\n")}\n---\nbody\n`;
const decision = { id: "D-002", kind: "decision", title: "T", rule: "Use git" };
const check = (fields: Record<string, string>, path = "decisions/D-002.md", ids = ["D-001"]) =>
  validateArtifact(path, md(fields), kinds, ids).errors;

test("built-in kinds", () => {
  assert.deepEqual(Object.keys(kinds), ["intent", "plan", "decision"]);
  assert.equal(kinds.plan.onApprove, "publish");
});

test("project kinds are added", () => {
  const r = artifactKinds({ artifact_kinds: { release: { dir: "releases/", id: "R", approval: "owner" } } });
  assert.deepEqual(r.errors, []);
  assert.equal(r.kinds.release.dir, "releases");
});

test("bad and clashing kinds are reported", () => {
  const r = artifactKinds({ artifact_kinds: { a: { dir: "approvals", id: "X" }, b: { dir: "b", id: "D" } } });
  assert.equal(r.errors.length, 2);
});

test("front matter is parsed, with CRLF", () => {
  const r = parseFrontMatter("---\r\nid: I-001\r\n---\r\nhello");
  assert.deepEqual(r.data, { id: "I-001" });
  assert.equal(r.body, "hello");
});

test("missing front matter", () => {
  assert.equal(parseFrontMatter("# title").data, null);
});

test("valid decision", () => assert.deepEqual(check(decision), []));

test("id must equal the file name", () => assert.equal(check(decision, "decisions/D-003.md").length, 1));

test("id must carry the kind prefix", () => {
  assert.equal(check({ ...decision, id: "I-002" }, "decisions/I-002.md").length, 1);
});

test("kind must match and title must exist", () => {
  assert.equal(check({ ...decision, kind: "intent", title: "''" }).length, 2);
});

test("decision rule is required and limited to 160", () => {
  assert.equal(check({ ...decision, rule: "''" }).length, 1);
  assert.deepEqual(check({ ...decision, rule: "x".repeat(160) }), []);
  assert.equal(check({ ...decision, rule: "x".repeat(161) }).length, 1);
});

test("supersedes must name an existing other id", () => {
  assert.deepEqual(check({ ...decision, supersedes: "D-001" }), []);
  assert.equal(check({ ...decision, supersedes: "D-009" }).length, 1);
  assert.equal(check({ ...decision, supersedes: "D-002" }, undefined, ["D-002"]).length, 1);
});

test("a yaml plan is validated as one mapping", () => {
  const r = validateArtifact("plans/W-001.yaml", "id: W-001\nkind: plan\ntitle: Wave\n", kinds, []);
  assert.deepEqual(r.errors, []);
});

test("supersedes chains leave only the newest", () => {
  const r = decisionsInForce([
    { id: "D-003", rule: "c", supersedes: "D-002" },
    { id: "D-001", rule: "a" },
    { id: "D-002", rule: "b", supersedes: ["D-001"] },
    { id: "D-004", rule: "d" },
  ]);
  assert.deepEqual(r, [{ id: "D-003", rule: "c" }, { id: "D-004", rule: "d" }]);
});
