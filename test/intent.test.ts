import { test } from "node:test";
import assert from "node:assert/strict";
import { parseIntent } from "../src/intent.ts";

const P = "intents/I-001.md";
const doc = (fm: string, body = "I want a companion system.\n") => `---\n${fm}\n---\n${body}`;
const GOOD = "id: I-001\nkind: intent\ntitle: Founder companion system";

function errorsOf(path: string, src: string): string[] {
  const r = parseIntent(path, src);
  assert.equal(r.ok, false);
  return r.ok ? [] : r.errors;
}

test("valid intent", () => {
  const r = parseIntent(P, doc(GOOD));
  assert.deepEqual(r, {
    ok: true,
    intent: { id: "I-001", title: "Founder companion system", body: "I want a companion system." },
  });
});

test("accepts CRLF and a BOM", () => {
  const r = parseIntent(P, "\uFEFF" + doc(GOOD).replace(/\n/g, "\r\n"));
  assert.equal(r.ok, true);
});

test("path outside intents/ is rejected", () => {
  assert.match(errorsOf("plans/I-001.md", doc(GOOD))[0], /not an intent file/);
  assert.match(errorsOf("I-001.md", doc(GOOD))[0], /not an intent file/);
});

test("non-markdown file is rejected", () => {
  assert.match(errorsOf("intents/I-001.yaml", doc(GOOD))[0], /not an intent file/);
});

test("missing front matter", () => {
  assert.match(errorsOf(P, "just text")[0], /missing front matter/);
});

test("invalid YAML", () => {
  assert.match(errorsOf(P, doc("id: [unclosed"))[0], /invalid YAML/);
});

test("front matter that is not a mapping", () => {
  assert.match(errorsOf(P, doc("- a\n- b"))[0], /must be a mapping/);
});

test("id must match the file name", () => {
  const errs = errorsOf(P, doc("id: I-002\nkind: intent\ntitle: T"));
  assert.deepEqual(errs, [`${P}: id must equal the file name`]);
});

test("id must have the I-NNN shape", () => {
  const errs = errorsOf("intents/X-1.md", doc("id: X-1\nkind: intent\ntitle: T"));
  assert.deepEqual(errs, ["intents/X-1.md: id must look like I-001"]);
});

test("missing id reports both id errors", () => {
  const errs = errorsOf(P, doc("kind: intent\ntitle: T"));
  assert.equal(errs.length, 2);
});

test("kind must be intent", () => {
  assert.deepEqual(errorsOf(P, doc("id: I-001\nkind: plan\ntitle: T")), [`${P}: kind must be intent`]);
  assert.deepEqual(errorsOf(P, doc("id: I-001\ntitle: T")), [`${P}: kind must be intent`]);
});

test("title is required", () => {
  assert.deepEqual(errorsOf(P, doc("id: I-001\nkind: intent")), [`${P}: title is required`]);
  assert.deepEqual(errorsOf(P, doc("id: I-001\nkind: intent\ntitle: '   '")), [`${P}: title is required`]);
});

test("body is required", () => {
  assert.deepEqual(errorsOf(P, doc(GOOD, "")), [`${P}: body is required`]);
  assert.deepEqual(errorsOf(P, doc(GOOD, "  \n\n \n")), [`${P}: body is required`]);
});

test("several errors are all reported", () => {
  const errs = errorsOf(P, doc("id: I-009\nkind: plan", ""));
  assert.equal(errs.length, 4);
});
