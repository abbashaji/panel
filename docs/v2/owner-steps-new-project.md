# New project: owner steps

Owner-only. Nothing here decides anything: choices NP-1 to NP-6 are in `decision-new-project.md`. No cell touched a protected file; every protected change below is yours. Sources: `decision-new-project.md`, `owner-steps-phase4-wave-f.md`, `checks/build-map.md`, the live `cell-gate.yml` and `src/kit.ts` as read on main. **UNVERIFIED** = not seen in those files.

The admin key is only ever typed into the panel. Never give it to a chat, a cell or a file.

## Before you start

- The deployed Worker is v1.2.0 (phases 1 to 3). Nothing in New project is live until the release below.
- Confirm the build cells C-324, C-325, C-330 and C-331 are merged and `main` is green.
- Write down `git rev-parse 'gate^{commit}'`: it is the rollback target for the tag.

## Exact edits

### `.github/workflows/cell-gate.yml` (live file)

The live file on main already holds the new trigger on line 27, and the CELL_GATE template in `src/kit.ts` (line 312) now holds the same text. If your copy still shows the old line, replace it.

Old text (line 27):

`    if: startsWith(github.head_ref, 'cell/') && github.event.pull_request.head.repo.full_name == github.repository`

New text:

`    if: (startsWith(github.head_ref, 'cell/') || startsWith(github.head_ref, 'plan/') || startsWith(github.head_ref, 'genesis/')) && github.event.pull_request.head.repo.full_name == github.repository`

Optional: the comment on line 3 of the template still says only `cell/C-NNN`. The live comment already names all three kinds. Descriptions only; no behaviour changes.

### Merge with the PR title as subject

The template's merge step (in the `verdict` job of `cell-checks.yml`, `src/kit.ts` about line 255) runs `gh pr merge "$PR_NUMBER" --repo "$GITHUB_REPOSITORY" --squash --subject "$PR_TITLE" --delete-branch --match-head-commit "$HEAD_SHA"`, with `PR_TITLE: ${{ inputs.title }}` in the job `env`. The live `cell-checks.yml` was not read for this cell: UNVERIFIED. Compare its merge step with the template. If `--subject "$PR_TITLE"` or the `PR_TITLE` env line is missing, add them as in the template. Old: `--squash --delete-branch`. New: `--squash --subject "$PR_TITLE" --delete-branch`.

### `blueprint.yaml`

None. The build cells showed no change to it.

Commit workflow edits straight to `main`: the gate runs the workflow from the base branch. Roll back by reverting the commit.

## Release and tag

1. Confirm no `cell/`, `plan/` or `genesis/` PR is open.
2. Move the tag `gate` to the green main commit that holds the engine change of C-325: `git tag -f gate <sha>` then `git push -f origin refs/tags/gate`. Check with `git ls-remote origin 'refs/tags/gate*'`.
3. Tag the next version (v1.3.0; v1.2.0 already exists) on that commit and run `bash scripts/release.sh`.
4. Verify: in the panel, install into a throwaway empty repository and check that the install commit holds the new kit (the `cell-gate.yml` trigger with `genesis/`, and the marker `.github/blueprint-kit.version` equal to the new version). Until then the deployed Worker still installs the old kit.

Roll back: `git tag -f gate <old sha>`, push it, and redeploy `v1.2.0` with `scripts/release.sh`.

## Founder migration

U1: migrate `founder` by hand once. It is the only other repository known to hold the Python kit.

1. List its `tools/**` Python files, its workflows and `.github/blueprint-kit.version`. The exact Python file list is UNVERIFIED (not read).
2. Replace its workflows with the new kit templates, with the same engine tag.
3. Remove the Python gate files only after one cell, one plan and one genesis PR have passed.
4. Checks in that repository: Actions is enabled; squash merge is allowed; the `gate` job starts on a `cell/`, `plan/` and `genesis/` branch; its merge commit subject equals the PR title; the engine is fetched from the public `abbashaji/panel` by tag with no token.

## Owner checklist

Facts only GitHub or you can show:

- The empty repository is created (default branch `main`).
- It is added to the token with Contents, Pull requests, Actions and Workflows write.
- Actions is enabled on it.
- Squash merge is allowed.
- Branch protection and required checks on the new repository do not block the token pushing the install commit to `main`. If a check is required, write down its exact name.
- The engine tag is fetched without a token: `abbashaji/panel` is public (an anonymous clone worked on 2026-12-12). Recheck it if that changes.

## Drill

1. In the panel, open the New project form and look at it yourself: CI does not render it. Check labels, the idea field and its 4 KB cap, the Start card.
2. Create a project for the empty repository. Do not type the admin key anywhere but the panel.
3. Confirm exactly one install commit on `main` with the kit files, `intents/I-001.md` and `cells/.gitkeep`.
4. Press Start. Confirm the genesis PR is gated and merges with the subject `genesis(I-001):`.
5. Record the results in `docs/v2/phase4-report.md`. Delete the test repository afterwards.
