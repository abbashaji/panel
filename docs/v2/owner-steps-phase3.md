# Phase 3 owner steps

Owner-only. Cells cannot do these: they touch protected files, the gate tag or production. Do them in this order, then run `phase3-drill.md`.

## 1. Workflow change (protected `.github/**`)
The plan gate only runs if the workflow starts it for `plan/` branches. Source: the note at the top of `test/plan_gate.test.ts`.
1. In `.github/workflows/cell-gate.yml`, job `gate:`, change
   `if: startsWith(github.head_ref, 'cell/') && github.event.pull_request.head.repo.full_name == github.repository`
   to
   `if: (startsWith(github.head_ref, 'cell/') || startsWith(github.head_ref, 'plan/')) && github.event.pull_request.head.repo.full_name == github.repository`
2. Update the comment above that line ("every PR opened from a cell/C-NNN branch") to also mention `plan/W-NNN`.
3. Open `.github/workflows/cell-checks.yml` and confirm two things: it passes `branch` and `title` to `engine/gate.ts` unchanged, and it has no other `cell/`-only condition (merge subject, labels). This cell did not read that file, so this check is still open. If it has such a condition, fix it in the same commit.

## 2. `blueprint.yaml` entries (protected)
Add these to the project's `blueprint.yaml`. This cell did not read the file's schema, so copy the exact syntax from the default in `src/kit.ts` (`KIT_FILES["blueprint.yaml"]`) and from the phase 1 steps; do not guess it.
- Artifact kind `intent`, files `intents/I-NNN.md`.
- Artifact kind `plan`, files `plans/W-NNN.yaml`.
- `max_wave_cells`: the most cells one plan may contain. The plan gate reads it from the base `blueprint.yaml` on `main`. Pick a number you can review in one sitting.

## 3. Move the gate tag
Changes to `engine/`, `src/plan.ts`, `src/artifacts.ts`, `src/approvals.ts` merge on `main` but take effect only when the `gate` tag moves.
1. Confirm `main` is green.
2. Move the tag `gate` to the `main` commit you want, and push it.

## 4. Release
1. Tag the commit `v1.3.0` (phases 1 and 2 are tagged `v1.1.0`, `v1.2.0` once you release them; use the next free number).
2. Run `bash scripts/release.sh` from that tagged commit.
3. `v1.0.0` stays the rollback.

## 5. Drill
Run `docs/v2/phase3-drill.md` and record results in `docs/v2/phase3-report.md`.
