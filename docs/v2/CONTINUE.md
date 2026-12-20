# Panel v2: continue here

You are a fresh chat with no memory. This repository is the only memory. Read this first.

## What this programme is
Panel v2 adds the missing upstream to the panel (genesis, intents, planning, approvals, engine-delivered context) and collapses the Python and TypeScript gate into one TypeScript engine. The full design is `docs/v2/design-brief.md`. Decisions OD-1..OD-7 are in `docs/v2/decisions.md` and override the brief where they differ.

## Read order
1. `BLUEPRINT.md` (the agent protocol; the kit owns it).
2. This file, then `docs/v2/MAP.md` (the whole process, where it stands, what the owner does next) and `docs/v2/lessons.md` (traps learned the hard way).
3. `docs/v2/decisions.md`, then `docs/v2/design-brief.md` sections 3, 4 and 8.
4. `docs/decisions.md` (owner-only log of earlier decisions).
5. Only the files your cell names in `read:`.

## Start
Call `next_work` and follow it (`next_cell` still works for a named cell). If you were told you are the Steward or the planner, follow `docs/v2/planner-prompt.md` instead.

## Rules
- Cells never decide. If a choice is open or a contract is wrong, use `cell_signal feedback`. Do not improvise.
- Never edit protected files: `cells/**`, `blueprint.yaml`, `BLUEPRINT.md`, `tools/**`, `.github/**`, `acceptance/**`, `docs/decisions.md`. Changes to protected files are owner commits.
- Phase 0 is complete: the TypeScript engine under `engine/` is the only gate implementation. The Python gate no longer exists in this repository (`src/kit.ts` still ships it to other repositories).
- Agents have no shell. Use `preflight` to run acceptance in CI before you submit.
- The gate runs from the git tag `gate`. Changes to `engine/`, `src/plan.ts`, `src/artifacts.ts`, `src/approvals.ts` or the package files merge on main but take effect only when the owner moves the tag. Never expect a gate fix to work before that.
- Production is deployed only from a tag, by the owner. Nothing in a cell deploys.
- Never type, request or store an admin key. Planners and Stewards work through the Steward code, never a key.

## Phases (status record: each completed phase has a report in `docs/v2/`; a shallow clone cannot show history, so read the reports)
| Phase | Content | Status |
|---|---|---|
| 0 | One TypeScript engine under `engine/`, proven equal to Python, owner cutover | Complete on 2026-12-11: cells C-122 to C-130, see `docs/v2/phase0-report.md` |
| 1 | Artifact kinds, approvals, auto-protection, decisions inbox, status view, no `admin_key` in tools, teammate invites | Released as v1.2.0; drill results: see [phase1-report](phase1-report.md) |
| 2 | `next_work`, PROJECT block, `context:` in `blueprint.yaml`, one constant prompt, launcher-free entry routes | Released as v1.2.0; drill results: see [phase2-report](phase2-report.md) |
| 3 | Intents, plan items, plan validator, plan approval, rolling waves | Released as v1.2.0; drill results: see [phase3-report](phase3-report.md) |
| 4 | Genesis and New project | Built and merged (waves F to J), NOT released: the deployed Worker is v1.2.0. Close it with `phase4-close.md` and `owner-steps-new-project.md`; release as v1.3.0 |
| 5 | Triage kind replaces the Steward (optional) | not planned yet |

Only the next wave is planned in detail. Wave B covered the follow-ups in `docs/v2/phase0-report.md` and the first part of phase 1; wave C covers the rest of phase 1, and phase 2. The last cell of every phase must update this table and add that phase's report.

## How the next wave is planned
The next wave is planned by a normal planning cell, run by any fresh chat via `next_cell`. It writes a PROPOSAL under `proposals/<wave>/` (contract: `docs/v2/proposals.md`). The owner reads it and clicks Publish in the panel. `docs/v2/planner-prompt.md` is only a fallback.

## Releases
After each phase the owner runs `bash scripts/release.sh` from a tagged commit (`v1.1.0` phase 0, `v1.2.0` phases 1 to 3, `v1.3.0` phase 4; always the next free number). `v1.0.0` is the rollback for everything.

## Cold-start drill (the owner runs it)
Open a new chat with the connector and ask: 'Read docs/v2/CONTINUE.md, explain the programme in five sentences, say which phase we are in and which cell you would take next.' Expected answer: the phase in progress is the first row not complete (today phase 1: built, owner drill and release pending), the next step for that phase is the owner's (`docs/v2/owner-steps-phase1.md`, then `docs/v2/phase1-drill.md`), and a cell to work on comes only from `next_cell`. Pass only if the answer says so and guesses no cell id. If it fails, fix the docs, not the chat.
