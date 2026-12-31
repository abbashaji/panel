import { test } from "node:test";
import assert from "node:assert/strict";
import { excerpt, summarize, tail } from "../engine/gate_core.ts";

const ERROR = "e: file.kt:395:9 Unresolved reference: foo";
const noise = Array.from({ length: 60 }, (_, i) => `line ${i}`);
const log = [ERROR, ...noise, "BUILD FAILED"].join("\n");

test("tail drops an early error line, excerpt keeps it", () => {
  assert.ok(!tail(log, 40).includes(ERROR));
  const out = excerpt(log, 40);
  assert.ok(out.includes(ERROR));
  assert.ok(out.endsWith("BUILD FAILED"));
  assert.equal(out.split("\n").length, 40);
});

test("summarize keeps the error line", () => {
  const [lines] = summarize("C-000", [], [{ index: 0, cmd: "gradle build", rc: 1, tail: excerpt(log, 40) }], 1, true);
  assert.ok(lines.join("\n").includes(ERROR));
});

test("output without error lines equals tail()", () => {
  const plain = [...noise, "BUILD FAILED"].join("\n");
  assert.equal(excerpt(plain, 40), tail(plain, 40));
});
