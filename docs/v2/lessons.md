# Lessons: traps learned the hard way

Short on purpose. Each was met once; none should be met twice.

## The plan and the gate
- Cells are immutable and the plan validator checks every merged cell. A new cell that touches a file owned by an older cell must depend on it. Compute the minimal edges with the real validator on a copy; do not guess.
- Never protect, through `protected_paths`, a path that a merged cell already owns: the plan becomes invalid and every later cell fails. Pin the gate by the tag `gate` instead.
- The gate executes more than the Inbox 'Gate changes' list shows. Review with `python3 scripts/gate-diff.py origin/main`, which follows the imports.
- Cells that are green alone can disagree once merged (C-327 against an older test). `main-health` now runs everything on every push to main. Run `npx tsc --noEmit` and `npm test` before a release: `release.sh` does not typecheck.
- A published cell whose id lies inside a pending proposal's range invalidates that proposal. Use a free gap id, or re-plan.

## Owner commits and Windows
- A commit to a protected file is an owner commit and bypasses the gate. Keep it small and verify it first, ideally as a tested patch plus a script.
- Apply patches with `git apply --cached`, commit, then `git reset --hard`. A plain apply leaves stale files and line-ending trouble.
- Use Git Bash for `scripts/*.sh` (PowerShell's `bash` is WSL, which has no Node). Tests that need a POSIX shell use `posixOnly`.
- Pushing workflow files needs a token with the `workflow` scope. Old saved Windows credentials cause 'password authentication is not supported'.
- Public repositories block `pull_request_target` by default; an Actions policy that allows it was needed for the gate.

## Keys, tags and releases
- The admin key never goes into a chat, a cell or a file. After the phase 1 release no connector tool takes it; privileged acts are panel actions.
- Each phase takes the next free release tag. Documents written before a release can quote a tag that is already used: check `git tag` first.
- A chat's connector tool list can be stale after a release. Remove and re-add the connector.

## How planning behaves
- When a choice belongs to the owner, a planner correctly stops. Answer the owner choices in one batch and record them in `decisions.md`.
- Waves that only document unknowns the owner can settle by looking are waste. Observe (the drill), then plan.
- Never ask the owner for transport steps (mint a code, paste a prompt). Planning is a cell; the owner's part is one Publish click.

## Still not verified (as of wave J)
The squash subject GitHub uses without `--subject`; whether a PR with no acceptance commands passes the verdict job and merges; the repository settings of a new repository (Actions, squash merge, token scopes, branch protection); which kit the deployed Worker installs.
