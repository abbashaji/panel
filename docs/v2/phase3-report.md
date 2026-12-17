# Phase 3 report: intents, plans and rolling waves

Status: built; owner steps, drill and release pending. This file is the record for any fresh chat.

## What this phase covers
Intents, plan items, the plan gate (`engine/plan_gate.ts`), plan approval (`/panel/api/approvals`), the plan inbox and the next-wave signal (`plan_due`).

## Verification
- `test/phase3_flow.test.ts` was written in cell C-176 to chain the phase 3 steps with fakes: an accepted intent with no plan shows `plan_due` reason `no_plan`; a valid plan passes the plan gate on a real git checkout; Approve commits the cells and the approval record in one commit; the next plan is due (`next_wave`) once the plan's cells are done; a plan assuming an unaccepted decision is refused by the gate and by Approve.
- This report was written from reading `test/plan_gate.test.ts`, `test/plan_approval.test.ts`, `test/plan_inbox.test.ts` and `docs/v2/phase2-report.md`. No test run is recorded here. CI on the C-176 pull request is the first run of the new test.

## Not verified
- The step 'a fresh chat is handed planning work' is stood in for by `plan_due` in the owner view. `next_work` returning a plan item was not read in this cell, and the phase 2 report says its tests covered build items only.
- The workflow change in `owner-steps-phase3.md` step 1 and the `cell-checks.yml` check are not done or read.
- The exact `blueprint.yaml` syntax for the intent and plan kinds was not read.
- Nothing was run against live GitHub or the deployed panel.

## Drill results
The owner drill (`phase3-drill.md`) has not been run. No results recorded.

## Follow-ups
- Run the owner steps, then the drill, and record results above.
- Confirm `next_work` offers a plan item for a due plan, or plan it.
