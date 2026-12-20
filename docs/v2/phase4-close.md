# Phase 4 close sheet

Owner-only. It says what must be true before the phase 4 row of `docs/v2/CONTINUE.md` may say Complete, and how you record it. It repeats no step: every step is in `docs/v2/owner-steps-new-project.md`, under the headings Exact edits, Release and tag, Founder migration, Owner checklist and Drill. Nothing here decides anything.

The admin key is typed only into the panel. Never give it to a chat, a cell or a file, and never write it here.

## Done when

All of these are observable facts. Each is yours to confirm; a merged cell proves only that its acceptance passed.

1. The workflow edits under Exact edits are on `main`: the `cell-gate.yml` trigger names `cell/`, `plan/` and `genesis/`, and the merge step of `cell-checks.yml` passes `--subject "$PR_TITLE"` with the `PR_TITLE` env line.
2. The tag `gate` points to the green `main` commit that holds the engine change of C-325, checked with `git ls-remote origin 'refs/tags/gate*'` (Release and tag, step 2).
3. The release tag (v1.2.0) is on that commit and `bash scripts/release.sh` has run (Release and tag, step 3). The deployed Worker is no longer v1.1.0.
4. An install into a throwaway empty repository holds the new kit: the `cell-gate.yml` trigger with `genesis/` and `.github/blueprint-kit.version` equal to the new version (Release and tag, step 4).
5. Every item of the Owner checklist is true: the empty repository exists, the token has Contents, Pull requests, Actions and Workflows write on it, Actions is enabled, squash merge is allowed, branch protection does not block the install push, and `abbashaji/panel` is public.
6. The Founder migration is done (U1): one cell, one plan and one genesis PR passed in `founder` before its Python gate files were removed.
7. You looked at the New project form yourself (labels, the idea field with its 4 KB cap, the Start card). CI does not render it.
8. `main` of the throwaway repository has exactly one install commit, holding the kit files, `intents/I-001.md` and `cells/.gitkeep`.
9. The genesis PR was gated and merged, and its merge commit subject on `main` is `genesis(I-001):` followed by the PR title text.
10. The open items under Not verified in `docs/v2/phase4-report.md` are each answered by what you saw in the drill, or each written down in the Drill results table as still open: the squash subject without `--subject`, whether a PR with no acceptance commands passes the verdict job and merges, the live preflight workflow, the repository settings, which kit the deployed Worker installs.
11. The Drill results table (below) has a pass for every row.

## How to record the drill

Write the result of each drill step under `## Drill results` in `docs/v2/phase4-report.md`, replacing the line that says Not recorded. Use this table, one row per step of the Drill section of `owner-steps-new-project.md`:

```
| Step | Pass or fail | Note |
|---|---|---|
| 1. Open the New project form and look at it | | |
| 2. Create a project for the empty repository | | |
| 3. Confirm one install commit on main | | |
| 4. Press Start; genesis PR gated and merged as genesis(I-001): | | |
| 5. Record results; delete the test repository | | |
```

Put the date and the commit sha you checked in each note. Commit the file to `main` yourself; `docs/v2` is not protected.

## If a step fails

Name the step that failed. Write the failure in the Drill results table: pass or fail `fail`, and in the note what you saw and the exact message. Start no workaround and edit no workflow to make it pass. The next planning cell reads that table. `docs/v2/proposals.md` says how new work is planned: a planning cell writes a proposal, and you read it and click Publish in the panel.

## After the drill

When every row of the table is a pass and every item of Done when is true, change the phase 4 row of `docs/v2/CONTINUE.md`. Replace the date placeholder with the day you finish.

Old text (the row as it stands after C-337):

`| 4 | Genesis and New project | Built; owner steps, drill and release pending, see [phase4-report](phase4-report.md) and `owner-steps-new-project.md` |`

New text:

`| 4 | Genesis and New project | Complete on YYYY-MM-DD: owner steps, drill and release done, see [phase4-report](phase4-report.md) |`

Also change the first line of `docs/v2/phase4-report.md` that starts `Status:` to say Complete with the same date. Commit both to `main`.
