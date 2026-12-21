# Phase 4: preflight and validate-plan workflow check (C-345)

Read on the cell branch: `.github/workflows/cell-preflight.yml`, `.github/workflows/validate-plan.yml`, and the `CELL_PREFLIGHT` and `VALIDATE_PLAN` templates in `src/kit.ts`.

## Live preflight workflow

- File: `.github/workflows/cell-preflight.yml` (`name: cell-preflight`, 39 lines).
- Started by: `workflow_dispatch` only (lines 11-12).
- Inputs: one, `cell_id` (string, required), described as "Cell id, e.g. C-007" (lines 13-17).
- Differences from `CELL_PREFLIGHT`, comparing by eye and reading the template's `@{{` as `${{`:
  - Comment at line 8: the live file says `next_cell`, the template says `next_cell --ci`.
  - No other difference seen.

## Plan and genesis branches

- The branch is the fixed prefix `cell/` followed by the input: `branch: cell/${{ inputs.cell_id }}` (line 36). It is passed to `./.github/workflows/cell-checks.yml` (line 34).
- As written, this cannot produce a `plan/W-NNN` or `genesis/I-NNN` branch. An input of `W-001` gives `cell/W-001`; an input of `plan/W-001` gives `cell/plan/W-001`.
- The same input is used in the run title (line 9) and the concurrency group (line 23).

## validate-plan workflow

- File: `.github/workflows/validate-plan.yml` (31 lines).
- Started by: a push to `main` (lines 6-7) and `workflow_dispatch` (line 8). The comment at lines 3-4 says the gate dispatches it after its own merges.
- Runs: `node gate/engine/validate_graph.ts --root . --waves` (line 31), with the engine checked out from `refs/tags/gate`. The comment says the plan must stay a valid DAG.
- The text says nothing about `plans/` or `intents/` files.
- Differences from `VALIDATE_PLAN`:
  - The template has one more comment line, naming the engine tag and repository (`@@ENGINE_TAG@@`, `@@ENGINE_REPO@@`).
  - The template's gate checkout step has `repository: @@ENGINE_REPO@@`; the live step has no `repository:` key.
  - The template uses `@@ENGINE_TAG@@` in the step name and `ref`; the live file says `gate`.

## Not verified

- Other files in `.github/workflows/`: not listed, because `read_files` cannot list directories. A directory listing would settle it.
- What the called workflow does with `branch`: `.github/workflows/cell-checks.yml`.
- Whether `validate_graph.ts` reads `plans/` or `intents/` files: `engine/validate_graph.ts` and its imports, as of the tag `gate`.
- What the tag `gate` points to: GitHub's tag list.
- How `@{{` and the `@@...@@` placeholders are filled in: the rendering code in `src/kit.ts`, outside the lines read.
- What value is passed as `cell_id` for a plan or genesis item: the code that dispatches preflight (not identified in the files read).
- Whether the gate does dispatch `validate-plan.yml`: `.github/workflows/cell-checks.yml`.
- Whether either workflow is enabled and how a run behaves: only GitHub's Actions runs can show it.
