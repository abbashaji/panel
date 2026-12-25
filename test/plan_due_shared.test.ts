// One plan-due rule for next_work (planDue) and the panel (planDueOf).
import assert from "node:assert/strict";
import { test } from "node:test";
import { planDue, planDueAll, type PlanDueInput } from "../src/plan_due.ts";
import { planDueOf, type PlanFile } from "../src/panel/plan_view.ts";

const file = (n: number, intent: string, cells: string[], accepted: boolean, refused = false): PlanFile => ({
  path: `plans/W-00${n}.yaml`,
  plan: { intent, continues: true, cells: cells.map((id) => ({ id, title: "", dependencies: [], allowed_paths: ["a"], commands: ["x"] })) },
  accepted,
  refused,
});

test("a rejected later plan wins over a built one, and only the first entry has the plan id", () => {
  const plans = [file(1, "I-001", ["C-001"], true), file(2, "I-001", ["C-002"], false, true)];
  assert.deepEqual(planDueOf(["I-002", "I-001"], plans, { "C-001": "done" }), [
    { intent: "I-001", reason: "rejected", plan: "W-003" },
    { intent: "I-002", reason: "no_plan" },
  ]);
});

const input = (supersededBy: Record<string, string[]>, mergedCellIds: string[]): PlanDueInput => ({
  acceptedIntentIds: ["I-001"],
  plans: [{ id: "W-001", intent: "I-001", continues: true, status: "approved", cellIds: ["C-001"] }],
  mergedCellIds,
  existingCellIds: [],
  supersededBy,
});

test("a superseded cell counts as merged only when every replacement does, recursively", () => {
  const sup = { "C-001": ["C-002", "C-003"], "C-003": ["C-004"] };
  assert.equal(planDue(input(sup, ["C-002"])), null);
  assert.equal(planDue(input(sup, ["C-004"])), null);
  assert.equal(planDue(input(sup, ["C-002", "C-004"]))?.planId, "W-002");
});

test("a supersede cycle is never merged; planDue is the first of planDueAll", () => {
  assert.deepEqual(planDueAll(input({ "C-001": ["C-002"], "C-002": ["C-001"] }, [])), []);
  const two = { ...input({}, ["C-001"]), acceptedIntentIds: ["I-002", "I-001"] };
  assert.deepEqual(planDueAll(two).map((r) => r.intent), ["I-001", "I-002"]);
  assert.deepEqual(planDue(two), planDueAll(two)[0]);
});
