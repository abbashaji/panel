# Phase 4 report (partly built)

## Built
- `next_work` offers a genesis item first in an empty repository; a rejected intent makes the next id due with the reject note (`test/next_work_genesis.test.ts`).
- Genesis writes are limited to the intent and context files, and submit refuses anything else.
- The genesis flow is chained with fakes: genesis item, gate, Approve, plan item (`test/phase4_genesis_flow.test.ts`).

## Not verified
- No run against real GitHub, a real workflow or production. The merge is simulated in the test.
- The workflow does not yet start the gate for `genesis/` branches (owner step).
- The owner drill has not been run.
- `.github/workflows/cell-checks.yml` was not read.

## Remains
- The steps and drill in `owner-steps-phase4.md`, including moving the `gate` tag and releasing.
- The New project part of phase 4: this cell did not build or verify it.
