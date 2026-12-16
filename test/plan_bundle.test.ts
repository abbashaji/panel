import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePlan, validatePlan, type Plan, type PlanContext } from "../src/plan_bundle.ts";

const cell = (id: string, file: string, extra: Record<string, unknown> = {}) => ({
  id,
  title: "t",
  goal: "g",
  read: ["README.md"],
  allowed_paths: [file],
  outputs: [file],
  acceptance: [{ cmd: "true" }],
  ...extra,
});

const plan = (cells = [cell("C-002", "src/b.ts")]): Plan => ({ id: "W-001", intent: "I-001", continues: true, assumes: ["D-001"], cells });

const ctx = (over: Partial<PlanContext> = {}): PlanContext => ({
  existingCells: { "C-001": cell("C-001", "src/a.ts") },
  acceptedIds: ["D-001"],
  protectedPaths: ["intents/I-001.md"],
  maxWaveCells: 3,
  firstCellId: "C-002",
  ...over,
});

const has = (errors: string[], part: string) => assert.ok(errors.some((e) => e.includes(part)), `${part} not in ${errors.join("; ")}`);

// JSON is valid YAML.
const text = JSON.stringify({ ...plan(), kind: "plan" });

test("parses a plan", () => {
  const r = parsePlan("plans/W-001.yaml", text);
  assert.deepEqual(r, { ok: true, plan: plan() });
});

test("rejects bad path, id, yaml and fields", () => {
  const errorsOf = (path: string, t: string) => {
    const r = parsePlan(path, t);
    assert.equal(r.ok, false);
    return r.ok ? [] : r.errors;
  };
  has(errorsOf("cells/W-001.yaml", text), "plans/W-NNN.yaml");
  has(errorsOf("plans/W-002.yaml", text), "must equal file name");
  has(errorsOf("plans/W-001.yaml", "a: ["), "invalid YAML");
  has(errorsOf("plans/W-001.yaml", "- a"), "must be a mapping");
  const e = errorsOf("plans/W-001.yaml", "id: W-001\ncells: []\n");
  for (const part of ["kind", "intent", "continues", "assumes", "cells"]) has(e, part);
  has(errorsOf("plans/W-001.yaml", JSON.stringify({ ...plan([cell("C-002", "a"), cell("C-002", "b")]), kind: "plan" })), "duplicate id");
});

test("accepts a valid plan", () => {
  assert.deepEqual(validatePlan(plan(), ctx()), []);
});

test("runs the existing plan rules on existing plus proposed cells", () => {
  has(validatePlan(plan([cell("C-002", "src/a.ts")]), ctx()), "paths overlap");
  assert.deepEqual(validatePlan(plan([cell("C-002", "src/a.ts", { after: ["C-001"] })]), ctx()), []);
});

test("rejects unaccepted assumptions, protected paths and large waves", () => {
  has(validatePlan(plan(), ctx({ acceptedIds: [] })), "not accepted");
  has(validatePlan(plan([cell("C-002", "intents/I-001.md")]), ctx()), "touches protected path");
  has(validatePlan(plan([cell("C-002", "cells/C-009.yaml")]), ctx({ protectedPaths: [] })), "touches protected path");
  has(validatePlan(plan(), ctx({ maxWaveCells: 0 })), "max_wave_cells");
});

test("rejects incomplete cells", () => {
  const e = validatePlan(plan([cell("C-002", "src/b.ts", { goal: "", read: [], outputs: [], acceptance: [] })]), ctx());
  for (const k of ["goal", "read", "outputs", "acceptance"]) has(e, `missing '${k}'`);
});

test("requires consecutive new ids", () => {
  has(validatePlan(plan([cell("C-003", "src/b.ts")]), ctx()), "expected id C-002");
  has(validatePlan(plan([cell("C-001", "src/b.ts")]), ctx()), "already exists");
});
