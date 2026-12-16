# Wave D: phase 2 remainder and phase 3
Final: no

| id | title | depends on | outputs |
|---|---|---|---|
| C-178 | Cross-repo next_work and stale context comment | C-166 | test/cross_repo.test.ts |
| C-168 | Start link repo selection: proposal | C-166 | docs/v2/proposal-start-link.md |
| C-169 | Intent artifact | C-178 | src/intent.ts, test/intent.test.ts |
| C-170 | Plan bundle parser and validator | C-178 | src/plan_bundle.ts, test/plan_bundle.test.ts |
| C-171 | Plan-due computation and id reservation | C-178 | src/plan_due.ts, test/plan_due.test.ts |
| C-172 | Gate for plan items | C-170 | test/plan_gate.test.ts |
| C-173 | next_work hands out plan items | C-169, C-171, C-172 | test/next_work_plan.test.ts |
| C-174 | Approve and Reject for intents and plans | C-173 | test/plan_approval.test.ts |
| C-175 | Inbox shows proposed intents and plans | C-174 | test/plan_inbox.test.ts |
| C-176 | Phase 3 flow test, owner steps, drill and report | C-168, C-175 | 5 files |
| C-179 | Plan wave E | C-176 | proposals/wave-e/PROPOSAL.md |

## Scope
What is left of phases 1 and 2 as cell work (C-178, C-168), then all of phase 3 of docs/v2/design-brief.md (C-169 to C-176). The phase 1 and 2 releases and drills are owner actions and get no cells. Phases 4 and 5 remain.

## Decisions honoured
- OD-1, OD-8: rules stay in TypeScript. Gate changes (C-172) take effect only when the owner moves the tag gate.
- OD-2: plan approval re-enters the key. No cell handles a real key.
- OD-3: the Steward is unchanged.
- OD-4: plan/W-NNN branches and plan(W-NNN): subjects; cell names unchanged.
- OD-5: approvers default to the owner.
- OD-6: only the owner deploys, from a tag.

## Assumptions and unverified points
- [UNVERIFIED] No source file was opened (this cell's read list is documents only). File names come from those documents. Wiring cells therefore get all of src/ and run one after another.
- [UNVERIFIED] Where the panel UI lives. C-175 allows src/ and public/ and publishes a replacement cell if the UI is elsewhere.
- C-167 already exists in cells/ and was not read, so the first cell is C-178 and the closing cell C-179. C-177 is unused. The owner should check that C-167 does not already cover part of this wave.
- Cells list direct dependencies on C-161 to C-164 because of path ownership; the table shows only the main edge.
- A Reject is stored as an approval record with verdict reject and a note, following the data model of the brief.
- The kit still ships the Python gate (OD-1 amendment). Migrating it is not in phases 1 to 3 and is not planned here.

## Owner steps
1. Publish this proposal.
2. Finish the pending phase 1 and 2 owner steps and drills.
3. Read docs/v2/proposal-start-link.md after C-168 merges and choose.
4. After C-176 merges, follow docs/v2/owner-steps-phase3.md (it covers blueprint.yaml and the gate tag).
