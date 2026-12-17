# Phase 4 owner steps, wave F: make genesis PRs work

Owner-only. Do the steps in order. Written in cell C-306 from `owner-steps-phase4.md`, `phase4-workflow-check.md` and `proposal-new-project.md` only. No code, workflow, tag or repository setting was read or run, so every expected result below is what should happen, not something observed.

## What this replaces in owner-steps-phase4.md

| Old step | Here |
|---|---|
| 0, wire the genesis gate into `engine/gate.ts` | step 1 (now a check, not a task, if wave F did it) |
| 1, move the gate tag | step 2 |
| 2, workflow change | step 3 |
| 3, Blueprint settings | step 5 |
| 4, drill | steps 4 to 9 |

Record the results in `docs/v2/phase4-report.md`, as before.

## Open choices that block or shape steps

None of these is decided here (`proposal-new-project.md`, section 4).

| Choice | Affects |
|---|---|
| NP-1, gate shape (G1, G2, G3) | step 3 cannot be done until this is answered |
| NP-3, idea storage | whether a new repo already holds `intents/I-001.md`; the drill assumes it does not |
| NP-4, credential and repo creation | how the Worker gets access to the test repo (step 4) |
| NP-5, engine access | whether the test repo can check out the engine (step 4) |
| NP-6, Python or TypeScript kit | which gate `init_blueprint` installs (step 4) |

## 1. Check the engine wiring on main

1. Confirm the wave F cells are merged and `main` is green. This cell waited on C-302, C-308 and C-304 and did not read what C-302 or C-308 changed.
2. Open `engine/gate.ts` on `main`. It must import `staticCheckAny` from `./genesis_gate.ts`, not from `./plan_gate.ts`.

- Expected: the import points to `./genesis_gate.ts`.
- If not: stop. Publish a cell for that change, with a test that runs `engine/gate.ts` on a `genesis/` branch.
- Roll back: nothing changed.

## 2. Move the gate tag

The workflows run the engine from tag `gate`, so this takes effect at once in this repo and in every installed repo.

1. `git fetch origin --tags --force`
2. `git rev-parse 'gate^{commit}'` and write the sha down. It is the rollback target.
3. Confirm no `cell/`, `plan/` or `genesis/` PR is open.
4. `git tag -f gate <sha of the green main commit from step 1>`
5. `git push -f origin refs/tags/gate`

- Expected: `git ls-remote origin 'refs/tags/gate*'` shows the new sha (on the `^{}` line if the tag is annotated). The next cell PR still passes and merges.
- Roll back: `git tag -f gate <old sha>` and `git push -f origin refs/tags/gate`.

## 3. Workflow edit (needs NP-1)

Today only head branches starting `cell/` start the gate job (`cell-gate.yml:27`), so a `genesis/I-001` PR gets no check and no merge.

| NP-1 answer | What it means for this step |
|---|---|
| G1 | `cell-gate.yml:27` must also accept `genesis/` (and `plan/`), keeping the same-repository condition |
| G2 | line 27 stays; a new workflow file with its own trigger is needed for each new kind. That file is not written yet |
| G3 | no edit; genesis PRs are not gated, so stop here: the drill cannot pass |

Under G1 the line becomes:

`if: (startsWith(github.head_ref, 'cell/') || startsWith(github.head_ref, 'plan/') || startsWith(github.head_ref, 'genesis/')) && github.event.pull_request.head.repo.full_name == github.repository`

The other edits found by the workflow check are descriptions only: the comment at the top of `cell-gate.yml`, and `cell-checks.yml:22` and `:30` (name `genesis/I-NNN` and `genesis(I-NNN):`). `cell-gate.yml:15` needs no change if the default branch is `main`. `cell-checks.yml:88-94` already passes branch and title to the engine.

- Commit straight to `main`. The workflow runs from the base branch, so an edit inside the genesis PR has no effect.
- Expected: the next cell PR is gated and merges as before.
- Roll back: revert that commit on `main`.

The kit template (`src/kit.ts`, the CELL_GATE line, `kit.ts:312`) has the same `cell/`-only condition. Editing this repo's workflow does not change what gets installed elsewhere. Changing the template is a code change for a cell, after NP-1.

## 4. Make the empty test repository

1. Create a new repository with a README only, default branch `main`, no branch protection.
2. Give the Worker's credential access to it (how depends on NP-4).
3. Install Blueprint with `init_blueprint`. Which kit the deployed Worker installs is unverified (NP-6).
4. Apply the step 3 edit to the test repo's own `.github/workflows/cell-gate.yml`, on `main`.
5. In Settings, check that Actions is enabled, squash merge is allowed, and the default squash commit message uses the PR title (the gate expects the subject `genesis(I-001):`; the setting is unverified).

- Expected: the kit files are on `main`; no cells and no intents. `validate-plan` may run on the install commit; whether it passes with no cells is unverified, so note the result.
- Engine access: if `abbashaji/panel` is private, the checkout of the engine is expected to fail (NP-5). Whether it is private is unverified.
- Roll back: delete the test repository and remove it from the credential.

## 5. Blueprint settings in the test repo

In its `blueprint.yaml` on `main`, set `context:` (the context files) and `context_budget_kb` (your number; without a budget the genesis gate allows no context bytes).

- Expected: the commit is on `main`.
- Roll back: revert it.

## 6. Negative check: the gate must reject a bad genesis PR

Do this first. A gate that merges everything would also pass the steps below, and it is unverified how the verdict job treats a PR with no acceptance commands.

1. By hand, open a PR from branch `genesis/I-001`, title `genesis(I-001): bad`, that adds a file `outside.txt`.
2. Wait for the run, then close the PR and delete the branch.

- Expected: the gate job starts and fails, and nothing merges.
- If no job starts: step 3 is missing in the test repo. If it merges: stop, roll back step 2, and report it.
- Roll back a wrong merge: revert the commit on the test repo's `main`.

## 7. Genesis claim and PR

1. In a new chat, call `next_work` for the test repo.
2. Answer the interview. The chat writes `intents/I-001.md` and the context files, then submits.

- Expected: `CLAIMED I-001`; the gate runs and the PR merges with the subject `genesis(I-001):`.
- If the gate fails on an empty acceptance matrix: the fix is in the engine or at `cell-checks.yml:234`; which one is unverified.
- If `next_work` is missing: the deployed Worker does not serve it; record that and stop.
- Roll back: close the PR and delete the branch, or revert the merge commit. Whether a claim must also be cleared in the Worker is unverified.

## 8. Approve the intent

Approve `I-001` in the panel.

- Expected: an approval record is committed and the intent counts as accepted.
- Roll back: deleting the test repository is the only rollback this cell can vouch for.

## 9. Plan claim

Call `next_work` again.

- Expected: `CLAIMED W-001`. Let the chat write and finish the plan. This has not been tested; a `plan/W-001` PR also needs the step 3 edit.
- Roll back: close the PR and delete the branch.

When the drill is recorded, delete the test repository. To undo wave F as a whole, do the rollback of step 2, then step 3.
