# Release v1.2.0: phases 1 to 3 as one release

v1.1.0 was already used by phase 0, so phases 1, 2 and 3 ship together as v1.2.0.

## Done
On 2026-12-12, by the owner with a prepared and tested script:
- The `gate` tag moved to the reviewed commit `3a432fd`, after a review of the 14 files the gate executes (no new dependencies).
- One commit, `9eb303c`, on main:
  - `blueprint.yaml`: `artifact_kinds`, `approvers`, `context`, `context_budget_kb`, `max_wave_cells`.
  - `BLUEPRINT.md`: the `next_work` wording.
  - `.github/workflows/cell-gate.yml`: the gate starts for `cell/`, `plan/` and `genesis/` branches.
  - Six small fixes: the web type `PanelGenesisDue` (it failed the web mirror test) and five test type errors.
- Verified before the push on a fresh clone: typecheck clean, plan of 210 cells valid, 856 root tests and 351 web tests passing.

## Remaining
1. Staging check: `deploy/staging/OWNER-STEPS.md`, then the five checks of step 4 in `docs/v2/owner-steps-phase2.md`.
2. Release: `git tag v1.2.0` on the main commit, `git push origin v1.2.0`, then `bash scripts/release.sh` from the tagged commit (Git Bash or WSL).
3. In a fresh chat confirm that `next_work` exists; if it is missing, remove and re-add the connector.
4. In the panel Inbox approve decisions D-001 to D-008 (the key is typed in the panel only). Then add the closing line of step 4 in `docs/v2/owner-steps-phase1.md` to `docs/decisions.md`.
5. Set the launcher stored prompt to exactly `Call next_work and follow it.`
6. Rotate the admin key (`npx wrangler secret put ADMIN_TOKEN`). After the release no connector tool takes it.
7. Run `docs/v2/phase1-drill.md`, `phase2-drill.md` and `phase3-drill.md` and record the results.
8. Publish the wave I proposal (re-planned by C-322) with the Publish button of the panel.

## Known follow-ups
- Add an `lstat` symlink check to `engine/plan_gate.ts`, as `engine/genesis_gate.ts` already has.
- Pass `--subject` to `gh pr merge` in the kit template and in the workflow (decision NP-1), so a repository's squash default cannot change the merge subject.
- Add `src/genesis.ts`, `src/intent.ts`, `src/plan_bundle.ts` and `src/proposals.ts` to the gate-review file list in the owner-steps documents: the gate imports them, and the old list missed them.
