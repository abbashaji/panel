# Reviewing and promoting gate changes

The merge gate runs its code from the git tag `gate`, not from `main`. Cells can change that code on `main`;
it reaches the gate only when the owner moves the tag. The panel Inbox item 'Gate changes' means: the code the
gate executes differs between the tag and `main`. Its file list is only a hint and can miss files, so review with the script.

## Review
1. `git fetch --tags --force && git checkout main && git pull`
2. `python3 scripts/gate-diff.py origin/main` lists every file the gate executes (it follows the imports) and the full diff.
3. Check, for each changed hunk:
   - no new dependency in `package.json` or `package-lock.json`;
   - no new network call, child process, environment read or file write outside the temporary directories;
   - the protected-path and approval logic is unchanged or stricter;
   - the merge conditions are unchanged, and new rules only add problems, never remove them;
   - a test covers the change.
4. `npm ci && npx tsc --noEmit && npm test` on that commit must pass.

## Promote (owner only; this approves a change to the safety net)
`git tag -f gate <the reviewed sha>` then `git push -f origin refs/tags/gate`. Do not promote a commit that was not reviewed.
Record the date and sha in the release notes of the next phase report.

## A fresh chat can do the review
It needs no repository access. In your clone run `python3 scripts/gate-diff.py origin/main > gate-diff.txt`, attach that file and this one, and ask:
'Review gate-diff.txt with the checklist in this document. Should I move the tag gate to origin/main?'
