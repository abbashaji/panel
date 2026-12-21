# Wave M: owner steps for the workflow differences

Final: yes

| id | title | depends on | outputs |
|---|---|---|---|
| C-348 | Write the owner steps for the workflow differences | C-345 | docs/v2/owner-steps-wave-m.md |

## What was looked at

- Drill: `## Drill results` in `docs/v2/phase4-report.md` says Not recorded. Nothing is planned for the drill; it is the owner's.
- `checks/phase4-engine-check.md`: by its reading of the code, a `plan/` or `genesis/` change with no static problems passes and a `cell/` change with no commands fails. No mismatch with `phase4-close.md` or `owner-steps-new-project.md` is shown, so no engine, source or test cell is planned and no step moves the tag `gate`. The report ran nothing and lists what only a real run can show.
- `checks/phase4-preflight-check.md`: the live preflight workflow builds only `cell/<id>` branches. Neither document above expects a preflight for a plan or genesis item, so no cell is planned for it.
- The same report shows differences between two live workflows and their templates in `src/kit.ts`. C-348 lists them as owner steps.
- Phase 5: not planned. Its row in `CONTINUE.md` says not planned yet, and `docs/v2/decisions.md` records no separate go-ahead beyond OD-3.
- Update kit button: not planned. The files this planning cell may read record no repository count from the owner above two.

## Why Final: yes

After C-348, only owner items remain: the steps, the drill and the release. A closing planning cell would be ready before the drill is recorded and would find the same state.

Consequence: if the drill records a failed step, no planning cell is waiting for it. A new one is then needed (`docs/v2/planner-prompt.md` is the fallback).
