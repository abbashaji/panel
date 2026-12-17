# Wave E: phase 3 remainder and the genesis core of phase 4
Final: no

| id | title | depends on | outputs |
|---|---|---|---|
| C-188 | Prove next_work drives the phase 3 flow | C-176, C-180 | test/phase3_next_work.test.ts |
| C-181 | Genesis-due computation | C-188 | src/genesis_due.ts, test/genesis_due.test.ts |
| C-182 | Genesis output validator | C-188 | src/genesis.ts, test/genesis.test.ts |
| C-183 | Gate for genesis items | C-182 | engine/genesis_gate.ts, test/genesis_gate.test.ts |
| C-184 | next_work hands out genesis items | C-181, C-183 | test/next_work_genesis.test.ts |
| C-185 | Owner view shows genesis due | C-184 | test/genesis_view.test.ts |
| C-186 | Kit gate and New project: proposal | C-176 | docs/v2/proposal-new-project.md |
| C-187 | Genesis flow test, owner steps and report | C-185, C-186 | 4 files |
| C-189 | Plan wave F | C-187 | proposals/wave-f/PROPOSAL.md |

## Scope
Phase 3 cell work left: proof that next_work (not only plan_due) offers plan items (C-188). Phase 3 owner steps, drill and release are owner actions and get no cells. C-180 already exists in cells/, owns src/panel/ and was not read, so C-188 waits for it and the owner should check it does not overlap this wave; C-188 is listed first because it runs first.

Phase 4, first part: the genesis item (C-181 to C-185) and a proposal for the open choices (C-186).

What remains of phase 4, for wave F: moving the kit to the TypeScript gate, the New project action and its panel screen, project profiles, and the phase 4 drill from an empty repo. Phase 5 also remains.

## Choice for the owner to check before publishing
The brief says genesis is due while there is no accepted intent and no cells. Read literally, it would be offered again while a merged intent waits for approval. This plan assumes genesis is not due while an intent is waiting, and is due again, with the next id and the note, after a Reject.

## Decisions honoured
- OD-1, OD-8: rules stay in TypeScript. C-183 takes effect only when the owner moves the tag gate.
- OD-2: no cell handles a key.
- OD-3: the Steward is unchanged.
- OD-4: genesis/I-NNN branches and genesis(I-NNN): subjects.
- OD-6: only the owner deploys.

## Unverified
- No source file was opened. File names come from the documents, so wiring cells get all of src/ and test/ and run one after another.

## Owner steps
1. Publish this proposal.
2. Finish the pending phase 1 to 3 owner steps and drills.
3. After C-186 merges, choose in docs/v2/proposal-new-project.md.
4. After C-187 merges, follow docs/v2/owner-steps-phase4.md.
