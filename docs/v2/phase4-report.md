# Phase 4 report: Genesis and New project

Status: partly built (2026-12-17).

## Built
- Genesis output validator: `src/genesis.ts`.
- `next_work` offers a genesis item to a repository with no cells and no intent, and `apply_changes`, `submit_cell` and `ci_result` accept its `I-NNN` id.
- Genesis gate: `engine/genesis_gate.ts`.
- `next_work` offers a plan item to a repository without cells once its intent is accepted (C-300).
- `test/phase4_genesis_flow.test.ts` chains genesis item, gate, Approve and plan item.

## Added in wave F
- `engine/gate.ts`, the gate command, now takes `staticCheckAny` from `engine/genesis_gate.ts`.
- `test/phase4_plan_finish.test.ts` (C-311) continues from the claimed plan item: the chat writes `plans/W-001.yaml`, `submit_cell` accepts it and opens a PR. A plan that assumes an unapproved artifact is refused and opens no PR.
- `phase4-workflow-check.md`: report on whether the gate workflows handle genesis PRs. It changed no workflow.
- `decision-new-project.md`: decision sheet for New project. No choice is made.
- `owner-steps-phase4-wave-f.md`: owner steps and drill to make genesis PRs work. Nothing in it has been run.

## Not verified
- The flow is proven with fakes only: no real GitHub, no real CI run, no real chat. The merge of the genesis PR is faked.
- Both flow tests use fakes. The genesis flow test calls `engine/genesis_gate.ts` directly, not the gate command; no test of the gate command on a `genesis/` branch was read for this report.
- The plan finish test stops at the open PR: the plan gate run in CI and the plan merge are not covered.
- Whether a PR with no acceptance commands passes the verdict job and merges.
- Branch protection, required checks and the squash-merge subject setting.
- Which kit the deployed Worker installs, and whether `abbashaji/panel` is public.
- Whether any "New project" entry point exists was not checked.

## Remains
- The owner steps in `owner-steps-phase4-wave-f.md`: check the wiring, move the gate tag, edit the workflow, then the drill. They replace steps 0 to 4 of `owner-steps-phase4.md`.
- When checked in wave F (`phase4-workflow-check.md`), only `cell/` branches started the gate, so a `genesis/` PR got no check and no merge.
- The template in `src/kit.ts` for other repositories has the same `cell/`-only condition; changing it needs a cell, after NP-1.
- The open choices NP-1 to NP-6 and Q7 in `decision-new-project.md`.
- The "New project" part of the phase, unless a check shows it exists.
