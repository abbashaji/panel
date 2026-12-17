# Phase 4 owner steps

Owner-only. Cells cannot do these: they touch protected files, the gate tag or production. Finish `owner-steps-phase3.md` first, then do these in order.

## 1. Workflow change (protected `.github/**`)
The genesis gate only runs if the workflow starts it for `genesis/` branches.
1. In `.github/workflows/cell-gate.yml`, job `gate:`, set
   `if: (startsWith(github.head_ref, 'cell/') || startsWith(github.head_ref, 'plan/') || startsWith(github.head_ref, 'genesis/')) && github.event.pull_request.head.repo.full_name == github.repository`
2. Update the comment above that line to mention `genesis/I-NNN`.
3. Check `.github/workflows/cell-checks.yml`: it must pass `branch` and `title` to `engine/gate.ts` unchanged and have no other `cell/`-only or `plan/`-only condition. This was not read while writing these steps.

## 2. Move the gate tag
The gate runs from the git tag `gate`, so genesis gate code on `main` has no effect until the tag moves.
1. Confirm `main` is green.
2. Move the tag `gate` to that `main` commit and push it.

## 3. Release
Tag the commit with the next free version and run `bash scripts/release.sh` from it. `v1.0.0` stays the rollback.

## 4. Drill
Use a new throwaway repository with the kit installed, no cells and no intent.
1. In a new chat, ask for the next work. Expect a genesis item `I-001` that interviews you.
2. Answer, and let the chat write `intents/I-001.md` and the context files, then submit.
3. Expect the gate to run on `genesis/I-001`, pass and merge.
4. Approve the intent in the panel.
5. In a new chat, ask for the next work. Expect a plan item `W-001`.

Record the results in `docs/v2/phase4-report.md`.
