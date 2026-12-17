# Wave F: finish the unblocked part of phase 4 (Genesis)
Final: no

## Scope
From `docs/v2/phase4-report.md`, everything that can be built without an open owner choice: genesis PRs pass through the real gate command, a repository with no cells validates, the plan claimed after genesis can be finished, and the unread kit workflows get read. The wave ends with owner steps, the NP ballot, an updated report and the next planning cell.

## Not in this wave
- Building New project (form, install commit, verbatim idea paragraph). It depends on NP-3 and NP-4 of `docs/v2/proposal-new-project.md`, and no choice on them is recorded in the files this planning cell read.
- Kit updates and engine access for other repositories (NP-2, NP-5, NP-6). Open.
- Edits to `.github/**` and moving the tag `gate`. Owner actions, listed by C-306.
- The real-repository drill. Owner action.
- Phase 5.

Wave G takes New project for whichever choices the owner has made by then. Phase 4 is not complete after this wave.

## Planning assumptions
- Wiring the existing genesis validator into `engine/gate.ts` is already settled by brief 4.4 and listed as remaining work in the phase report. It does not choose the workflow shape (NP-1), which stays open.
- Whether a New project entry point exists could not be checked from this cell's read list. It is a question to the owner in C-305.

## Cells

The table shows dependencies inside the wave. C-302, C-303, C-307 and C-308 also wait for older cells that own the same paths; those edges are in their yaml files.

| id | title | depends on | outputs |
|---|---|---|---|
| C-302 | Accept a repository with no cells in validate_graph | none | test/phase4_empty_graph.test.ts |
| C-303 | Prove the first plan can be finished after genesis | none | test/phase4_plan_finish.test.ts |
| C-304 | Check the workflows and kit templates for genesis PRs | none | docs/v2/phase4-workflow-check.md |
| C-305 | Decision sheet for the New project choices | C-304 | docs/v2/decision-new-project.md |
| C-306 | Owner steps for wave F | C-302, C-304, C-308 | docs/v2/owner-steps-phase4-wave-f.md |
| C-307 | Update the phase 4 report and CONTINUE | C-302, C-303, C-304, C-305, C-306, C-308 | docs/v2/phase4-report.md, docs/v2/CONTINUE.md |
| C-308 | Run the genesis gate from the gate command | none | engine/gate.ts, test/phase4_gate_genesis.test.ts |
| C-309 | Plan wave G | C-307 | proposals/wave-g/PROPOSAL.md |
