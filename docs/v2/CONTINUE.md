# Panel v2: continue here

You are a fresh chat with no memory. This repository is the only memory. Read this first.

## What this programme is
Panel v2 adds the missing upstream to the panel (genesis, intents, planning, approvals, engine-delivered context) and collapses the Python and TypeScript gate into one TypeScript engine. The full design is `docs/v2/design-brief.md`. Decisions OD-1..OD-7 are in `docs/v2/decisions.md` and override the brief where they differ.

## Read order
1. `BLUEPRINT.md` (the agent protocol; the kit owns it).
2. This file.
3. `docs/v2/decisions.md`, then `docs/v2/design-brief.md` sections 3, 4 and 8.
4. `docs/decisions.md` (owner-only log of earlier decisions).
5. Only the files your cell names in `read:`.

## Start
Call `next_cell(repo=abbashaji/panel)`. Pass `repo` in every tool call. If you were told you are the Steward or the planner, follow `docs/v2/planner-prompt.md` instead.

## Rules
- Cells never decide. If a choice is open or a contract is wrong, use `cell_signal feedback`. Do not improvise.
- Never edit protected files: `cells/**`, `blueprint.yaml`, `BLUEPRINT.md`, `tools/**`, `.github/**`, `acceptance/**`, `docs/decisions.md`. The phase 0 cutover is an owner commit.
- The Python tools in `tools/` are the oracle for phase 0. Match their behaviour and output text exactly. Never change them.
- Agents have no shell. Use `preflight` to run acceptance in CI before you submit.
- The gate runs from the git tag `gate`. Changes to `engine/`, `src/plan.ts` or the package files merge on main but take effect only when the owner moves the tag. Never expect a gate fix to work before that.
- Production is deployed only from a tag, by the owner. Nothing in a cell deploys.
- Never type, request or store an admin key. A key was exposed in an earlier chat; assume it is rotated.

## Phases (status is computed from git: use `ready_cells` and the merged `cell(C-NNN):` commits)
| Phase | Content | Cells |
|---|---|---|
| 0 | One TypeScript engine under `engine/`, proven equal to Python, owner cutover | C-122 to C-129 (wave A) |
| 1 | Artifact kinds, approvals, auto-protection, decisions inbox, status view, no `admin_key` in tools, teammate invites | not planned yet |
| 2 | `next_work`, PROJECT block, `context:` in `blueprint.yaml`, one constant prompt, launcher-free entry routes | not planned yet |
| 3 | Intents, plan items, plan validator, plan approval, rolling waves | not planned yet |
| 4 | Genesis and New project | not planned yet |
| 5 | Triage kind replaces the Steward (optional) | not planned yet |

Only the next wave is planned in detail. Wave B is planned after wave A has merged and the owner has done the phase 0 cutover.

## How the next wave is planned
Until phase 3 the panel cannot plan by itself. The owner starts a planner chat as Steward and pastes `docs/v2/planner-prompt.md` (the panel's Steward button mints the one-time code). The planner proposes the wave as a table, waits for the owner's 'publish', then publishes once.

## Releases
After each phase the owner runs `bash scripts/release.sh` from a tagged commit (`v1.1.0`, `v1.2.0`, ...). `v1.0.0` is the rollback for everything.

## Cold-start drill (the owner runs it)
Open a new chat with the connector and ask: 'Read docs/v2/CONTINUE.md, explain the programme in five sentences, say which phase we are in and which cell you would take next.' Pass only if the answer matches this file. If it fails, fix the docs, not the chat.
