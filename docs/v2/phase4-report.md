# Phase 4 report: Genesis and New project

Status: built; owner steps, drill and release pending (2026-12-20).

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

## Added in the New project cells
Cells C-324 to C-332. Sources: `docs/v2/checks/build-map.md`, `docs/v2/checks/source-map.md` and `docs/v2/owner-steps-new-project.md`. A merged cell means its acceptance passed, nothing more. None of the three documents maps an item to a cell, and none names a Worker action file, a panel route for New project, a form file or a flow test, so none is named here.
- Before the build, `checks/source-map.md` (Q7) found no New project button or page in the panel. Only the owner route `POST /panel/api/init-blueprint` and the MCP tool `init_blueprint` existed. `checks/build-map.md` lists the paths and test conventions the build was to use.
- `owner-steps-new-project.md` names C-324, C-325, C-330 and C-331 as the build cells and says the engine change is in C-325.
- The same document describes a New project form in the panel (labels, an idea field with a 4 KB cap, a Start card) and creating a project for an empty repository. It describes the expected result as one install commit on `main` with the kit files, `intents/I-001.md` and `cells/.gitkeep`, then a gated genesis PR that merges with the subject `genesis(I-001):`. That is what the drill is to confirm; nothing here says it was run.
- It says the `CELL_GATE` template in `src/kit.ts` and the live `cell-gate.yml` hold the same trigger for `cell/`, `plan/` and `genesis/` branches. It gives the owner edits (the merge subject), the release and tag steps, the founder migration, an owner checklist and the drill.

## Checked in wave J
From `docs/v2/checks/phase4-close-check.md` (read-only research):
- Merge step: the live `cell-checks.yml` has no `--subject "$PR_TITLE"` and no `PR_TITLE` env; the `CELL_CHECKS` template in `src/kit.ts` has both. The squash subject GitHub then uses is unverified.
- Trigger: the live `cell-gate.yml` and the `CELL_GATE` template hold the same condition (`cell/`, `plan/`, `genesis/`); only a comment differs.
- No acceptance commands: the workflow YAML does not decide whether the verdict passes and merges. That depends on the engine `aggregate` exit status and the engine value of `runnable`, both unverified.
- Branch kinds: `cell-gate.yml` starts on all three prefixes and `cell-checks.yml` has no prefix condition. Whether the engine accepts `plan/` and `genesis/` branches was not read there. The `CELL_PREFLIGHT` template builds `cell/<id>` only; the live preflight file was not read.
- Only GitHub or a real run can show: the squash subject without `--subject`, `download-artifact` with no `acc-*` artifact, which commit the tag `gate` points to, and repository settings.
- `test/phase4_gate_command_genesis.test.ts` (C-335) runs the gate command `node engine/gate.ts` on a `genesis/I-001` branch in real git checkouts. A valid change exits 0 with PASS. A wrong title, a stray file, a missing context file, a protected path and a PR with no files each exit non-zero with the expected message.
- `test/phase4_gate_plan.test.ts` (C-336) runs the gate command on a `plan/W-001` branch. A valid plan exits 0. A wrong title, an assumed artifact with no approval, a protected path, a second file, no files, a missing plan output and an unparsable plan each exit non-zero. With `--preflight` the title is not checked.

## Not verified
- The flow is proven with fakes only: no real GitHub, no real CI run, no real chat. The merge of the genesis PR is faked.
- Both flow tests use fakes. The genesis flow test calls `engine/genesis_gate.ts` directly. Settled in wave J: `test/phase4_gate_command_genesis.test.ts` runs the gate command on a `genesis/` branch.
- The plan finish test stops at the open PR: the plan gate run in CI and the plan merge are not covered. Wave J covers the gate command on a `plan/` branch (`test/phase4_gate_plan.test.ts`), not the run in CI or the merge.
- Whether a PR with no acceptance commands passes the verdict job and merges.
- Branch protection, required checks and the squash-merge subject setting.
- Which kit the deployed Worker installs, and whether `abbashaji/panel` is public.
- No wave J file checks that the New project form exists or renders; CI does not render it. `owner-steps-new-project.md` describes it, and the drill is where the owner looks at it.
- The open items of `checks/phase4-close-check.md` (squash subject without `--subject`, engine behaviour for zero acceptance commands, the live preflight workflow, repository settings).

## Drill results
Not recorded. The owner records the drill of docs/v2/owner-steps-new-project.md here; see docs/v2/phase4-close.md.

## Remains
- The owner steps in `owner-steps-new-project.md`: the workflow edits, move the gate tag, tag the next version and run `scripts/release.sh`, the founder migration, the checklist, then the drill. This report does not say whether it replaces `owner-steps-phase4-wave-f.md`.
- When checked in wave F (`phase4-workflow-check.md`), only `cell/` branches started the gate. In wave J (`checks/phase4-close-check.md`) the live `cell-gate.yml` starts on `cell/`, `plan/` and `genesis/` branches.
- Wave J found the `CELL_GATE` template in `src/kit.ts` has the same trigger as the live file. The live `cell-checks.yml` lacks the `--subject "$PR_TITLE"` merge option that the `CELL_CHECKS` template has; `owner-steps-new-project.md` lists adding it as an owner edit.
- The open choices NP-1 to NP-6 and Q7 in `decision-new-project.md`.
- The drill of `owner-steps-new-project.md` and the release of the phase.
