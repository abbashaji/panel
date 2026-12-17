# Check: which engine rule refuses a first plan when `cells/` is missing

Cell C-317. Read-only research. Nothing here is decided and no source file was changed.

## Result: not found

The line that raises the `cells` problem was **not found** in the files this cell allowed me to read. No path:lines is given for the cause, because none was seen.

## What was read

- `docs/v2/checks/gate-command.md`, `docs/v2/checks/empty-repo.md`
- `engine/gate.ts` (whole file)
- One level of its imports, as the cell notes allow: `engine/genesis_gate.ts` (whole), `engine/gate_core.ts` (whole), `src/plan.ts` (outline only, 828 lines)

## What was ruled out

- `engine/gate.ts` has no check for `cells/`. It calls `staticCheckAny(...)` imported from `engine/genesis_gate.ts`, builds the command list with `acceptanceCmds(cell)` from `src/plan.ts`, and in mode `check` always exits 0 (the verdict is made later by `aggregate` or `all`, through `summarize`).
- `engine/genesis_gate.ts` does not mention `cells/`. Its `staticCheckAny` sends `genesis/I-NNN` branches to `genesisCheck` and every other branch, including `plan/`, to `staticCheckPlanOrCell`, which is the `staticCheckAny` of `engine/plan_gate.ts` (lines 75-76 per gate-command.md).
- `engine/gate_core.ts` does read `join(trusted, "cells")` through `readCells` (in `staticCheck`), but that function serves `cell/C-NNN` branches (`BRANCH_RE`), not `plan/` branches, so it is not the rule behind the first-plan refusal. What `readCells` does with a missing directory is in `engine/io.ts`, which was not read.
- `src/plan.ts` was read as an outline only. Nothing in the outline names a `cells/` directory check; `loadCells(files)` takes file contents, not a path.

## Lead, not a finding

The `plan/` path ends in `engine/plan_gate.ts`, which is two imports away from `engine/gate.ts` and is not in this cell's read list. The problem text in gate-command.md mentions `cells` as "not found", which fits a directory read in `plan_gate.ts` or in `readCells` in `engine/io.ts`. I did not read either, so this is a guess about where to look next.

## The two validators

Not established. gate-command.md says the plan gate (engine/) refuses and that `submit_cell` accepts the same plan on the fake (`test/phase4_plan_finish.test.ts`). The `submit_cell` side in `src/` was not read here, so the disagreement is taken from that report, not confirmed.

## Files a fix would touch, and protection

Not determined. A fix would most likely be in `engine/plan_gate.ts` or `engine/io.ts` (unread), or in whatever installs the first commit (add `cells/.gitkeep`). Whether any of these is protected depends on `DEFAULT_PROTECTED` (`src/plan.ts`, defined near line 36, not read) and the `protected_paths` of the trusted `blueprint.yaml`. No fix is proposed.

## To finish this question

A follow-up cell would need `engine/plan_gate.ts`, `engine/io.ts` (`readCells`), the `submit_cell` plan check in `src/`, and `src/plan.ts` lines 36-44 in its read list.
