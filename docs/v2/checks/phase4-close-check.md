# Phase 4 close check: gate workflows against the New project flow

Written in cell C-334 at base 2f07d50. Read-only research: nothing is decided or proposed here and no source, workflow or kit file was changed. Every line number was read in this cell from the files as they are on this base; `kit.ts` means `src/kit.ts`. The line numbers in `docs/v2/owner-steps-new-project.md` and `docs/v2/checks/build-map.md` are from older bases and are off by one or more (see Question 2). **UNVERIFIED** = not seen in the files this cell may read; the file that would settle it is named.

## Merge step

No. The live `.github/workflows/cell-checks.yml` does not pass `--subject "$PR_TITLE"` and does not set `PR_TITLE` in any `env`.

- The one merge line, cell-checks.yml:243: `if gh pr merge "$PR_NUMBER" --repo "$GITHUB_REPOSITORY" --squash --delete-branch --match-head-commit "$HEAD_SHA"; then`
- The `verdict` job `env` (cell-checks.yml:178-181) holds only `GH_TOKEN`, `PR_NUMBER` and `HEAD_SHA`. The string `PR_TITLE` appears nowhere in the file.
- The title is used once, as `TITLE: ${{ inputs.title }}` in the `Static checks` step env (cell-checks.yml:89), where it goes to the engine as `--title "$TITLE"` (cell-checks.yml:94).
- The merge step runs only when `steps.agg.outcome == 'success' && inputs.merge` (cell-checks.yml:233-234). The gate passes `merge: true` (cell-gate.yml:38) and the title input is the PR title (cell-gate.yml:36).
- What squash subject GitHub gives a merge without `--subject`: UNVERIFIED. It depends on the repository's squash merge message setting, which only GitHub shows.

The live file therefore does not guarantee the subject `genesis(I-NNN):` or `plan(W-NNN):` for a merged genesis or plan PR. The input description at cell-checks.yml:30 still reads `PR title (must start with cell(C-NNN):)`, with no mention of `plan(W-NNN):` or `genesis(I-NNN):`.

## Template and live trigger

Trigger condition: the same text.

- Live `.github/workflows/cell-gate.yml:27`: `if: (startsWith(github.head_ref, 'cell/') || startsWith(github.head_ref, 'plan/') || startsWith(github.head_ref, 'genesis/')) && github.event.pull_request.head.repo.full_name == github.repository`
- Template `CELL_GATE` in kit.ts:313: the same text, character for character.
- Line numbers on this base: `CELL_CHECKS` starts at kit.ts:27 (as the cell said); `CELL_GATE` starts at kit.ts:287, not 286; its trigger is kit.ts:313, not 312. `docs/v2/owner-steps-new-project.md` and `docs/v2/checks/build-map.md` give 286 / 312 / 323; those are older bases.
- One difference outside the trigger, kit.ts:289: the template comment says `Runs for every PR opened from a cell/C-NNN branch.` The live comment (cell-gate.yml:3) names `cell/C-NNN, plan/W-NNN or genesis/I-NNN`. Comment only.

Merge step of the `CELL_CHECKS` template versus the live merge step, on the two points of Question 1: they differ on both.

| Point | Template (kit.ts) | Live (cell-checks.yml) |
|---|---|---|
| `PR_TITLE` in the `verdict` job `env` | present, kit.ts:210: `PR_TITLE: @{{ inputs.title }}` | absent (178-181) |
| `--subject "$PR_TITLE"` in the merge command | present, kit.ts:273: `... --squash --subject "$PR_TITLE" --delete-branch --match-head-commit "$HEAD_SHA"` | absent (243) |

Other differences seen while reading (not asked, listed as facts):

- Title input description: template kit.ts:56 names `cell(C-NNN):, plan(W-NNN): or genesis(I-NNN):`; live cell-checks.yml:30 names only `cell(C-NNN):`.
- The template adds `repository: @@ENGINE_REPO@@` to the `Pinned gate code` checkout of the `plan` job (kit.ts:95); the same key is in the `accept` and `verdict` pinned checkouts in the template text (line numbers not pinned here). The live file checks out `refs/tags/gate` of its own repository with no `repository:` key (cell-checks.yml:66-71). The template writes `${{` as `@{{`; the `render` function turns it back (kit.ts:20-25, line 22).

## No acceptance commands

What the live `cell-checks.yml` says, and no more:

- The `plan` job passes `matrix` and `runnable` from the `Static checks` step output (cell-checks.yml:56-58). Those values are written by the engine through `--github-output` (cell-checks.yml:96); the engine rule for a PR whose gate output has no commands: UNVERIFIED (`engine/gate.ts` not read).
- The `accept` job has `if: needs.plan.outputs.runnable == 'true'` (cell-checks.yml:104). It runs once per matrix entry (cell-checks.yml:109-112). The YAML gives no other path into it, so it runs only when `runnable` is the string `true`.
- The `verdict` job has `needs: [plan, accept]` and `if: always()` (cell-checks.yml:171-172). It therefore starts whether `accept` ran, failed or was not run.
- Its steps: download the `gate-check` artifact (201-204); download artifacts named `acc-*` into `results` with `merge-multiple: true` (205-209); run `aggregate` with `continue-on-error: true` (210-215); write the fallback summary text `FAIL (gate error)` if `summary/output.log` is empty (216-223); comment on failure when `steps.agg.outcome != 'success'` and a PR number is set (230-232); merge when `steps.agg.outcome == 'success' && inputs.merge` (233-234); fail the job when `steps.agg.outcome != 'success'` (252-254).
- The `gate-check` artifact is uploaded by the `plan` job in a step with no `if:` (cell-checks.yml:97-100), so it exists only when the `Static checks` step finished.
- The header comment (cell-checks.yml:12-13) says the verdict is green only if the static checks pass and every acceptance command exited 0, and that a missing result counts as a failure. It says nothing about zero commands.

So the YAML does not decide whether the verdict passes and merges, or fails, for a PR with no commands. The outcome is set by the exit status of the engine `--mode aggregate` call (cell-checks.yml:210-215). UNVERIFIED: the engine value of `runnable` for zero commands, and what `aggregate` returns when `results` has no files. The file that would settle both: `engine/gate.ts` (and any helper it imports for check and aggregate). A real run would settle both too.

## Branch kinds in the workflows

`cell-gate.yml` (live, 38 lines):
- Starts on `pull_request_target` for base `main`, types `opened`, `synchronize`, `reopened` (cell-gate.yml:13-16).
- Starts for head branches beginning `cell/`, `plan/` or `genesis/`, and only when the head repo is this repository (cell-gate.yml:27).
- Nothing in it parses a `C-NNN` id. It uses `github.head_ref` for the run name (11) and passes it as `branch` (34); the concurrency group is the PR number (22). No step depends on a `cell/` name.

`cell-checks.yml` (live, reusable, `workflow_call` at 19):
- It has no branch-prefix condition of its own; it is not started by a branch, only called.
- The branch is used as the checkout ref `inputs.sha || inputs.branch` (cell-checks.yml:75 and 129) and passed to the engine as `--branch "$BRANCH"` (cell-checks.yml:94).
- `C-NNN` and `cell/` appear only in text: the `branch` input description (22, `cell branch, e.g. cell/C-007`), the `title` description (30) and comments. No `run` or `if` step parses them.
- Whether the engine accepts `plan/W-NNN` and `genesis/I-NNN` branches and titles at this base: UNVERIFIED (`engine/gate.ts`, `engine/genesis_gate.ts`, `engine/plan_gate.ts` not read). `docs/v2/checks/build-map.md` says that, at base 859dd4c, `staticCheckAny` in `engine/genesis_gate.ts` sends a branch matching `GENESIS_BRANCH_RE` to `genesisCheck` and every other branch to the plan/cell check; those line numbers were not re-read here.

Preflight workflow:
- The live preflight workflow file is not in this cell's read list: its path and content are UNVERIFIED. The file that would settle it is the live workflow with `name: cell-preflight` under `.github/workflows/`.
- The `CELL_PREFLIGHT` template is in kit.ts:327-366. It starts only by `workflow_dispatch` with one required input `cell_id`, described as `Cell id, e.g. C-007` (kit.ts:338-343). It has no head-branch-prefix condition.
- It builds the branch as `cell/@{{ inputs.cell_id }}` (kit.ts:362), sets `title: preflight` (363), `merge: false` (364) and `preflight: true` (365). The `cell/` prefix is fixed in the template, so, as written, this workflow can only be pointed at a `cell/<id>` branch, not at `plan/W-NNN` or `genesis/I-NNN`. Whether the live file equals the template: UNVERIFIED.
- The run title `preflight <cell_id>` is meant for `next_cell --ci` (comment at kit.ts:333-334; run-name at kit.ts:335).

## Not verified

Only GitHub or a real run can show:

- The squash subject of a merged PR when `--subject` is not passed (repository merge-message setting).
- What GitHub does when `download-artifact` with `pattern: acc-*` finds no artifact (cell-checks.yml:205-209).
- That the engine at the tag `gate` is the one with the genesis and plan checks (which commit the tag `gate` points to; `git ls-remote` or the Actions run log).
- Which workflow files GitHub actually runs for a PR: for `pull_request_target` it is the file on the base branch, so the live file on `main` is the one that counts.
- Repository settings: Actions enabled, squash merge allowed, token permissions, branch protection and required checks.

Not read in this cell, so not stated:

- `engine/gate.ts`, `engine/genesis_gate.ts`, `engine/plan_gate.ts`: runnable and matrix for zero commands, aggregate result, branch and title rules for `plan/` and `genesis/`.
- The live preflight workflow, and `validate-plan.yml` (dispatched at cell-checks.yml:251; its template is at kit.ts:368 onward and runs on push to `main`, `workflow_dispatch`).
- The `founder` repository and any copy of the kit outside this repository.
