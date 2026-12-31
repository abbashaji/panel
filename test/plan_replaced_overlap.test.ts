import { test } from "node:test";
import assert from "node:assert/strict";

import * as plan from "../src/plan.ts";

const cell = (id: string, path: string, extra: Record<string, unknown> = {}): plan.Cell => ({
  id,
  title: id,
  goal: "g",
  allowed_paths: [path],
  outputs: [path],
  acceptance: [{ cmd: "true" }],
  ...extra,
});

const overlaps = (list: plan.Cell[]): string[] => {
  const cells = Object.fromEntries(list.map((c) => [c.id, c]));
  return plan.validate(cells, plan.loadConfig(null).cfg).errors.filter((e) => e.includes("paths overlap"));
};

test("a replaced cell takes no part in the overlap check", () => {
  const got = overlaps([cell("C-001", "a.ts"), cell("C-002", "b.ts", { supersedes: ["C-001"] }), cell("C-003", "a.ts")]);
  assert.deepEqual(got, []);
});

test("two live cells on the same file still overlap", () => {
  assert.equal(overlaps([cell("C-001", "a.ts"), cell("C-002", "a.ts")]).length, 1);
});
