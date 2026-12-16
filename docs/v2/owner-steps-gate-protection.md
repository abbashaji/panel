# Owner steps: turn on gate protection for approvals (C-144)

## Workflow change
None is needed. In `.github/workflows/cell-checks.yml` the `plan`, `accept` and `verdict` jobs each check out the whole default branch into `trusted/` (no sparse checkout). The static checks run in the `plan` job with `--trusted trusted`, so `trusted/approvals/` is already there.

## What changes after promotion
- A cell PR that adds, changes, renames or deletes a path with an `approve` record fails, even if the approval is stale. The message names the path and the approval id.
- A cell PR that touches anything under `approvals/` fails, also while the folder does not exist yet.
- A `.yaml` or `.yml` file under `approvals/` that is not a valid record fails every cell PR until you fix it on the default branch.
- To change an approved file, commit it to the default branch yourself. A planned cell that has to change it cannot pass.

## Promote
Nothing takes effect until you move the tag `gate` (decision OD-8). These are the steps of `docs/v2/phase0-report.md`, with `src/approvals.ts` added to the review because the gate now imports it:

1. `git fetch origin --tags --force`
2. Review: `git diff gate..origin/main -- engine src/plan.ts src/approvals.ts package.json package-lock.json`
3. `git tag -f gate <sha>` (the commit of `main` you reviewed)
4. `git push -f origin gate`

From now on include `src/approvals.ts` in every such review.
