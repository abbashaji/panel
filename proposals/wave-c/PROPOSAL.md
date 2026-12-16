# Wave C: the rest of phase 1, and phase 2
Final: no

| id | title | depends on | outputs |
|---|---|---|---|
| C-153 | Owner steps to register phase 1 and release v1.1.0 | C-152 | docs/v2/owner-steps-phase1.md |
| C-154 | OD-1 to OD-8 as decision artifacts | C-152 | decisions/D-001.md to D-008.md |
| C-155 | Phase 1 acceptance drill | C-152 | test/phase1_drill.test.ts, docs/v2/phase1-drill.md |
| C-156 | Phase 1 report and phase table | C-153, C-154, C-155 | docs/v2/phase1-report.md, docs/v2/CONTINUE.md |
| C-157 | Context config and the PROJECT block | C-152 | src/context.ts, test/context.test.ts |
| C-158 | Work queue core for next_work | C-152 | src/work_queue.ts, test/work_queue.test.ts |
| C-159 | Wire next_work, PROJECT block and the constant prompt | C-155, C-157, C-158 | test/next_work.test.ts |
| C-160 | Launcher-free entry routes | C-159 | test/entry_routes.test.ts |
| C-161 | Kit installs the next_work protocol | C-160 | src/kit.ts, test/kit_next_work.test.ts |
| C-162 | Phase 2 owner steps, drill and report | C-156, C-161 | 4 files under docs/v2/ |
| C-163 | Plan wave D | C-162 | proposals/wave-d/PROPOSAL.md |

## Scope
Phase 1 remainder (C-153 to C-156) and all of phase 2 of docs/v2/design-brief.md (C-157 to C-162). Phases 3 to 5 remain for later waves.

## Decisions honoured
- OD-1, OD-8: rules stay in TypeScript. Changes to src/plan.ts reach the gate only when the owner moves the tag gate.
- OD-2: no cell handles a key.
- OD-3: the Steward and its tools are unchanged.
- OD-4: cell/C-NNN branches and cell(C-NNN) subjects are unchanged.
- OD-5, OD-7: approvers default to the owner; identity and repo scope come from the grant.
- OD-6: staging Worker before the release; only the owner deploys, from a tag.

## Assumptions and unverified points
- next_cell stays as an alias of next_work so current chats and BLUEPRINT.md keep working. The owner may remove it later.
- NO_CLAIM applies only to tools that act on a claimed cell. Read-only, owner and Steward tools are exempt.
- [UNVERIFIED] Names of the Worker, connector tool and panel files under src/. Cells start from the tests and modules of wave B and follow their imports.
- [UNVERIFIED] That the Worker can list the repos of a grant. C-159 stops with feedback if it cannot.
- [UNVERIFIED] Whether the launcher is in this repo. C-162 leaves the launcher switch to the owner.
- [UNVERIFIED] Feedback from wave B cells was not read; this cell may not read them.
- The reports never mark a drill as passed. The owner runs the drills and records the result.

## Owner steps
1. Publish this proposal.
2. After C-153 and C-154 merge, follow docs/v2/owner-steps-phase1.md, then run the drill of docs/v2/phase1-drill.md.
3. After C-162 merges, follow docs/v2/owner-steps-phase2.md.
