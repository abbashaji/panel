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
- Never edit protected files: `cells/**`, `blueprint.yaml`, `BLUEPRINT.md`, `tools/**`, `.github/**`, `acceptance/**`, `docs/decisions.md`. Changes to protected files are owner commits.
- Phase 0 is complete: the TypeScript engine under `engine/` is the only gate implementation. The Python gate no longer exists in this repository (`src/kit.ts` still ships it to other repositories).
- Agents have no shell. Use `preflight` to run acceptance in CI before you submit.
- The gate runs from the git tag `gate`. Changes to `engine/`, `src/plan.ts` or the package files merge on main but take effect only when the owner moves the tag. Never expect a gate fix to work before that.
- Production is deployed only from a tag, by the owner. Nothing in a cell deploys.
- Never type, request or store an admin key. Planners and Stewards work through the Steward code, never a key.

## Phases (status record: each completed phase has a report in `docs/v2/`; a shallow clone cannot show history, so read the reports)
| Phase | Content | Status |
|---|---|---|
| 0 | One TypeScript engine under `engine/`, proven equal to Python, owner cutover | Complete on 2026-12-11: cells C-122 to C-130, see `docs/v2/phase0-report.md` |
| 1 | Artifact kinds, approvals, auto-protection, decisions inbox, status view, no `admin_key` in tools, teammate invites | not planned yet |
| 2 | `next_work`, PROJECT block, `context:` in `blueprint.yaml`, one constant prompt, launcher-free entry routes | not planned yet |
| 3 | Intents, plan items, plan validator, plan approval, rolling waves | not planned yet |
| 4 | Genesis and New project | not planned yet |
| 5 | Triage kind replaces the Steward (optional) | not planned yet |

Only the next wave is planned in detail. The next wave to plan is wave B: phase 1 plus the follow-ups in `docs/v2/phase0-report.md`. The last cell of every phase must update this table and add that phase's report.

## How the next wave is planned
Until phase 3 the panel cannot plan by itself. The owner starts a planner chat as Steward and pastes `docs/v2/planner-prompt.md` (the panel's Steward button mints the one-time code). The planner proposes the wave as a table, waits for the owner's 'publish', then publishes once.

## Releases
After each phase the owner runs `bash scripts/release.sh` from a tagged commit (`v1.1.0`, `v1.2.0`, ...). `v1.0.0` is the rollback for everything.

## Cold-start drill (the owner runs it)
Open a new chat with the connector and ask: 'Read docs/v2/CONTINUE.md, explain the programme in five sentences, say which phase we are in and which cell you would take next.' Expected answer: the phase in progress is the first row not complete (today phase 1, not planned yet), no cell is ready, and the next step is to plan the wave with the planner prompt. Pass only if the answer says so and names no cell to claim. If it fails, fix the docs, not the chat.
