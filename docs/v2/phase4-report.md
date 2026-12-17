# Phase 4 report: Genesis and New project

Status: partly built (2026-12-17).

## Built
- Genesis output validator: `src/genesis.ts`.
- `next_work` offers a genesis item to a repository with no cells and no intent, and `apply_changes`, `submit_cell` and `ci_result` accept its `I-NNN` id.
- Genesis gate: `engine/genesis_gate.ts`.
- `next_work` offers a plan item to a repository without cells once its intent is accepted (C-300).
- `test/phase4_genesis_flow.test.ts` chains genesis item, gate, Approve and plan item.

## Not verified
- The flow is proven with fakes only: no real GitHub, no real CI run, no real chat. The merge of the genesis PR is faked.
- The test calls `engine/genesis_gate.ts` directly, not the gate command.
- The test stops when the plan item is claimed: writing and finishing a plan from that claim is not covered.
- `cell-checks.yml` and the workflow templates that `src/kit.ts` ships to other repositories were not read.
- Whether any "New project" entry point exists was not checked.

## Remains
- `engine/gate.ts` does not call the genesis gate: `genesis/` PRs cannot pass in CI yet.
- The owner steps in `owner-steps-phase4.md` (gate tag, workflow, drill).
- The "New project" part of the phase, unless a check shows it exists.
