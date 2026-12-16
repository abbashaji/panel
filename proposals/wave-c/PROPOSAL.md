# Wave C: the rest of phase 1, and phase 2
Final: no

| id | title | depends on | outputs |
|---|---|---|---|
| C-156 | Owner steps to register phase 1 and release v1.1.0 | C-152 to C-155 | docs/v2/owner-steps-phase1.md |
| C-157 | OD-1 to OD-8 as decision artifacts | C-152 to C-155 | decisions/D-001.md to D-008.md |
| C-158 | Phase 1 acceptance drill | C-152 to C-155 | test/phase1_drill.test.ts, docs/v2/phase1-drill.md |
| C-159 | Phase 1 report and phase table | C-156, C-157, C-158 | docs/v2/phase1-report.md, docs/v2/CONTINUE.md |
| C-160 | Context config and the PROJECT block | C-152 to C-155 | src/context.ts, test/context.test.ts |
| C-161 | Work queue core for next_work | C-152 to C-155 | src/work_queue.ts, test/work_queue.test.ts |
| C-162 | Wire next_work, PROJECT block and the constant prompt | C-158, C-160, C-161 | test/next_work.test.ts |
| C-163 | Launcher-free entry routes | C-162 | test/entry_routes.test.ts |
| C-164 | Kit installs the next_work protocol | C-163 | src/kit.ts, test/kit_next_work.test.ts |
| C-165 | Phase 2 owner steps, drill and report | C-159, C-164 | 4 files under docs/v2/ |
| C-166 | Plan wave D | C-165 | proposals/wave-d/PROPOSAL.md |

## Scope
Phase 1 remainder (C-156 to C-159) and all of phase 2 of docs/v2/design-brief.md (C-160 to C-165). Phases 3 to 5 remain for later waves.

## Decisions honoured
- OD-1, OD-8: rules stay in TypeScript. Changes to src/plan.ts reach the gate only when the owner moves the tag gate.
- OD-2: no cell handles a key.
- OD-3: the Steward and its tools are unchanged.
- OD-4: cell/C-NNN branches and cell(C-NNN) subjects are unchanged.
- OD-5, OD-7: approvers default to the owner; identity and repo scope come from the grant.
- OD-6: staging Worker before the release; only the owner deploys, from a tag.

## Assumptions and unverified points
- [UNVERIFIED] C-153 to C-155 exist but were added after wave B was planned and were not read. The owner should check that they do not already cover part of this wave. New cells depend on them for path ownership.
- next_cell stays as an alias of next_work so current chats and BLUEPRINT.md keep working. The owner may remove it later.
- NO_CLAIM applies only to tools that act on a claimed cell. Read-only, owner and Steward tools are exempt.
- [UNVERIFIED] Names of the Worker, connector tool and panel files under src/. Cells start from the tests and modules of wave B and follow their imports.
- [UNVERIFIED] That the Worker can list the repos of a grant. C-162 stops with feedback if it cannot.
- [UNVERIFIED] Whether the launcher is in this repo. C-165 leaves the launcher switch to the owner.
- [UNVERIFIED] Feedback from wave B cells was not read; this cell may not read them.
- The reports never mark a drill as passed. The owner runs the drills and records the result.

## Owner steps
1. Publish this proposal.
2. After C-156 and C-157 merge, follow docs/v2/owner-steps-phase1.md, then run the drill of docs/v2/phase1-drill.md.
3. After C-165 merges, follow docs/v2/owner-steps-phase2.md.
