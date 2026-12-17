# Phase 4 owner steps

Owner-only unless noted. Do them in this order.

## 0. Wire the genesis gate into the gate command (code, not yet done)
`engine/gate.ts` imports `staticCheckAny` from `./plan_gate.ts`. It must import it from `./genesis_gate.ts`, which handles `genesis/` branches and passes every other branch to `plan_gate.ts`. Until then a `genesis/` PR is checked as a cell branch and cannot pass. `engine/` was outside the paths of the cell that wrote this file: publish a small cell for the one-line change (with a test that runs `engine/gate.ts` on a `genesis/` branch), or commit it yourself.

## 1. Move the gate tag
The gate runs from the git tag `gate`.
1. Confirm step 0 is merged and `main` is green.
2. Move the tag `gate` to that `main` commit and push it.

## 2. Workflow change (protected `.github/**`)
1. In `.github/workflows/cell-gate.yml`, job `gate:`, replace the `if:` line with
   `if: (startsWith(github.head_ref, 'cell/') || startsWith(github.head_ref, 'plan/') || startsWith(github.head_ref, 'genesis/')) && github.event.pull_request.head.repo.full_name == github.repository`
   On 2026-12-17 the line still allowed only `cell/`, so this also covers step 1 of `owner-steps-phase3.md`.
2. Update the comment at the top of the file to name `plan/W-NNN` and `genesis/I-NNN`.
3. Open `.github/workflows/cell-checks.yml` (not read by this cell): confirm it passes `branch` and `title` to `engine/gate.ts` unchanged and has no `cell/`-only condition (merge subject, labels). The merge subject must be `genesis(I-NNN):`.

## 3. Blueprint settings (protected)
A project that uses genesis needs `context:` (the context files) and `context_budget_kb` in `blueprint.yaml`. Without a budget the genesis gate allows no context bytes.

## 4. Drill
After steps 0 to 3, on a scratch repository with Blueprint installed, `context:` set and no cells or intents:
1. In a new chat, call `next_work`. Expect `CLAIMED I-001`.
2. Answer the interview. The chat writes `intents/I-001.md` and the context files, then submits.
3. Expect the PR to run the gate and merge with the subject `genesis(I-001):`.
4. Approve the intent in the panel.
5. Call `next_work` again. Expect `CLAIMED W-001`.
6. Let the chat write and finish the plan. Note whether this works: it has not been tested.

Record the results in `docs/v2/phase4-report.md`.
