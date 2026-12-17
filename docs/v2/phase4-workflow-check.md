# Phase 4 workflow check: do the gate workflows handle genesis PRs?

Report only. Written in cell C-304. No workflow was changed and none of G1, G2, G3 (proposal-new-project.md, section 1.2) is chosen here.

Read in this cell: `.github/workflows/cell-gate.yml` (38 lines), `.github/workflows/cell-checks.yml` (254 lines), `src/kit.ts` lines 27-366 (templates CELL_CHECKS, CELL_GATE, CELL_PREFLIGHT), `docs/v2/proposal-new-project.md` (all 180 lines).

Not read, so every claim about them is UNVERIFIED: `engine/gate.ts` (the engine the workflows call), `.github/workflows/cell-preflight.yml` and `validate-plan.yml` in this repo, `src/kit.ts` lines 367-540, `blueprint.yaml`, `BLUEPRINT.md`.

Line numbers are counted from the file text as read. `kit.ts:N` refers to lines inside the template strings. The kit templates equal the repo files except for the `@{{ }}` escaping and three extra `repository: @@ENGINE_REPO@@` lines (one per gate-code checkout: kit.ts:95, kit.ts:150 and kit.ts:220), so template line numbers run 1 to 3 higher than repo line numbers after each of those.

## 1. Which head branches and titles trigger and pass the gate

| Question | Answer | Evidence |
|---|---|---|
| Which head branches start the gate? | Only head branches starting `cell/`, from a PR whose head repo is this repository. A PR from `genesis/I-001` (or `plan/W-001`) starts no gate job. | `cell-gate.yml:27` (`if: startsWith(github.head_ref, 'cell/') && ...head.repo.full_name == github.repository`). Same in the kit template: `kit.ts:312`. |
| Which PR base branches? | `main` only. A genesis PR into `main` matches. | `cell-gate.yml:15`; `kit.ts:300` |
| Which events? | `opened`, `synchronize`, `reopened` via `pull_request_target` (workflow taken from the base branch). | `cell-gate.yml:14,16`; rationale `cell-gate.yml:5-8`; `kit.ts:299,301` |
| What title format is documented? | `cell(C-NNN):`. | `cell-checks.yml:30` (input description); `kit.ts:56` |
| Is the title format enforced, and by what? | UNVERIFIED. The workflow only hands the title to the engine as `--title` (`cell-checks.yml:89,94`; `kit.ts:116,121`). The comment at `cell-checks.yml:41` says preflight skips "title" checks, so a title check exists somewhere, but its pattern is in `engine/gate.ts`, which was not read. |
| Is the branch name format enforced? | UNVERIFIED. The input description says "cell branch, e.g. cell/C-007" (`cell-checks.yml:22`; `kit.ts:48`) and the branch goes to the engine as `--branch` (`cell-checks.yml:88,94`). Whether the engine accepts a prefix other than `cell/` is in `engine/gate.ts`. |
| What does a genesis/I-NNN PR get today? | No gate check and no merge from these workflows: the `gate` job is skipped by its `if` (`cell-gate.yml:27`). Whether the PR is then blocked by a required status check is UNVERIFIED (branch protection settings were not read). |
| Can preflight target a genesis branch? | Not through the kit template: the branch is built as `cell/` plus the input id. `kit.ts:361` (`branch: cell/@{{ inputs.cell_id }}`), title fixed to `preflight` at `kit.ts:362`. This repo's own `cell-preflight.yml` was not read: UNVERIFIED. |

So the answer for `genesis/I-NNN` with title `genesis(I-NNN):`: the branch prefix is not accepted by the trigger, and the title format is not accepted by the documented rule. Whether the engine would accept them if the workflow were triggered is UNVERIFIED.

## 2. Does the verdict job merge a PR whose acceptance matrix is empty?

Answer: UNVERIFIED. What the workflow text shows:

- The `plan` job produces `matrix` and `runnable` from the engine's static check (`cell-checks.yml:56-58,92-96`; `kit.ts:82-84,119-123`).
- The `accept` job runs only if `runnable == 'true'` (`cell-checks.yml:104`; `kit.ts:131`). Its matrix is `fromJSON(needs.plan.outputs.matrix)` (`cell-checks.yml:112`). With `runnable` not true, `accept` is skipped.
- The `verdict` job has `needs: [plan, accept]` and `if: always()` (`cell-checks.yml:171-172`; `kit.ts:199-200`), so it still runs when `accept` is skipped.
- `verdict` downloads the `gate-check` artifact and then every `acc-*` artifact (`cell-checks.yml:201-209`; `kit.ts:230-238`). Whether the second download step fails or passes when no `acc-*` artifact exists is UNVERIFIED (GitHub action behaviour, not tested here).
- The merge step runs when `steps.agg.outcome == 'success' && inputs.merge` (`cell-checks.yml:234`; `kit.ts:263`). `merge: true` is set for PRs (`cell-gate.yml:38`; `kit.ts:323`).
- `agg` is the step `node gate/engine/gate.ts --mode aggregate` (`cell-checks.yml:210-215`; `kit.ts:239-244`). Its result for zero acceptance results is decided in `engine/gate.ts`: UNVERIFIED. The header says a missing result counts as a failure (`cell-checks.yml:12-13`), which speaks about missing results of commands that were planned, not about an empty plan.
- Nothing in the YAML itself tests that the matrix is non-empty before merging. Nothing in the YAML itself forbids the merge either.

This agrees with F4 in `proposal-new-project.md` (verdict job not read there).

## 3. Lines the owner would have to change for a genesis/I-NNN PR to be gated and merged

These are the workflow lines only. The engine is not a workflow file and is moved through tag `gate` (`cell-checks.yml:66-71`), so any engine change is outside this list. Which of G1, G2 or G3 to follow is the owner's choice; the lines below are what each workflow change would touch, not a recommendation.

| Repo file and line | Kit template line | What it says now | Why it matters for `genesis/I-NNN` |
|---|---|---|---|
| `cell-gate.yml:27` | `kit.ts:312` | `if: startsWith(github.head_ref, 'cell/') && ...` | The only condition that starts the gate. For `genesis/` to be gated by this workflow, this condition has to accept `genesis/` (G1 shape). Under a separate-workflow shape (G2) this line stays and a new workflow file with its own trigger is added. Under G3 nothing is gated. |
| `cell-gate.yml:15` | `kit.ts:300` | `branches: [main]` | No change needed if the default branch is `main`, because a genesis PR also targets `main` (proposal 1.2). |
| `cell-checks.yml:30` | `kit.ts:56` | description names the title format `cell(C-NNN):` | Documentation only. It should name `genesis(I-NNN):` if that title is to be allowed. Changing it changes nothing at run time. |
| `cell-checks.yml:22` | `kit.ts:48` | description says "cell branch" | Documentation only. |
| `cell-checks.yml:88-94` | `kit.ts:115-121` | pass `--branch` and `--title` to the engine | No change needed in the workflow. What the engine does with a `genesis/` branch and a `genesis(...)` title is in `engine/gate.ts`: UNVERIFIED. |
| `cell-checks.yml:104`, `:171-172`, `:234` | `kit.ts:131`, `:199-200`, `:263` | accept needs `runnable`; verdict always runs; merge on aggregate success | Nothing here to change if the engine makes a plan with zero commands pass `aggregate` (proposal 1.2 point 3 expects genesis to have no acceptance commands). If it does not, the empty-matrix behaviour must change in the engine, or in the merge condition at `cell-checks.yml:234`. UNVERIFIED which. |
| `cell-checks.yml:243` | `kit.ts:272` | `gh pr merge ... --squash --delete-branch --match-head-commit` | Works for any head branch name. The squash subject default (PR title versus commit message) is a repository setting and was not checked: UNVERIFIED. Proposal 2.3 says genesis done is computed from a merge subject `genesis(I-001):`. |
| `kit.ts:361` | (no repo file read) | preflight branch is `cell/` plus id | Only if a genesis dry run is wanted. Not needed for gating or merging. |

Pre-condition that no line change removes: `pull_request_target` takes the workflow from the base branch (`cell-gate.yml:5-8`), so a changed `cell-gate.yml` must already be on `main` before the first genesis PR is opened (proposal 1.2, genesis point 1).

## 4. Note on template line numbers

The three `repository: @@ENGINE_REPO@@` lines are in the plan, accept and verdict gate-code checkouts, each directly before its `ref: refs/tags/@@ENGINE_TAG@@` line: `kit.ts:95` (plan job), `kit.ts:150` (accept job) and `kit.ts:220` (verdict job). Template line numbers quoted above for lines after each of these include the extra lines added before them (plus 26 before the first, plus 27 after it, plus 28 after the second, plus 29 after the third, counted from the line in `cell-checks.yml`). The repo file `cell-checks.yml` has no `repository:` line there because it checks out the tag `gate` of its own repository (`cell-checks.yml:66-71`).

## 5. Unverified points left

1. Title and branch rules in `engine/gate.ts` (section 1).
2. Result of `aggregate` for a plan with no acceptance commands, and the behaviour of the `acc-*` download step with no matches (section 2).
3. Branch protection or required checks that would block a PR with no gate (section 1).
4. Squash-merge subject setting (section 3).
5. Repo files `cell-preflight.yml` and `validate-plan.yml`, and `kit.ts:367-540`: not read.
