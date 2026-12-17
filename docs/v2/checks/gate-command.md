# Gate command on genesis and plan branches

Report only (cell C-312). No engine, source or workflow file was changed and nothing is decided here.

Method: `test/phase4_gate_command.test.ts` runs `node engine/gate.ts` as a child process on local git fixtures, in three modes: `check`, `aggregate` (on the check file, with no result files) and `all --run-acceptance`. The approval record in the plan fixtures is written by the owner route against `FakeGitHub`.

## Answers

| Case | `check` | `aggregate` and `all` | Command left to run? |
|---|---|---|---|
| (a) `genesis/I-001`, title `genesis(I-001): an idea`, valid output | exit 0, no problems | exit 0: accepted | No. `matrix={"index": []}`, `runnable=false` |
| (a, control) same branch, title `an idea` | exit 0, one problem (title) | exit 1: refused | No |
| (b) `plan/W-001`, title `plan(W-001): first plan`, valid plan, base has **no `cells/` directory** | exit 0, one problem (mentions `cells`, not found) | exit 1: refused | No |
| (b) same, base has `cells/.gitkeep` | exit 0, no problems | exit 0: accepted | No, although the planned cell C-001 names `node --test test/hello.test.ts` |
| (b) same, base has `cells/.gitkeep`, planned cell has no `acceptance` | exit 0, a problem naming acceptance | exit 1: refused | No |

## What each answer rests on

- `genesis/I-NNN` is routed to `genesisCheck`: `engine/genesis_gate.ts:15`, `:75`. Every other branch, including `plan/`, goes to `plan_gate.ts`: `engine/genesis_gate.ts:13`, `:76`.
- The genesis title rule, skipped under `--preflight`: `engine/genesis_gate.ts:40`.
- A genesis result always has `cell: null`: `engine/genesis_gate.ts:63`. With no cell the command list is empty: `engine/gate.ts:173`.
- `runnable` is false when there is a problem or no command: `engine/gate.ts:180`.
- `check` exits 0 even when there are problems: `engine/gate.ts:187`. Refusal shows up in `aggregate` (`engine/gate.ts:151-153`) and in `all` (`engine/gate.ts:200-202`).
- The plan answers are observed through the command. `engine/plan_gate.ts` was outside this cell's read list, so no line inside it is cited. The empty command list again follows from `engine/gate.ts:173`.

## Looks wrong (recorded, not fixed)

A valid first plan is refused when the trusted checkout has no `cells/` directory, and the same plan is accepted when that directory holds only an empty `.gitkeep`. A repository that has just been through genesis need not have `cells/` (the fixture in `test/phase4_genesis_flow.test.ts` has none), so as the gate is today its first plan PR would be refused. `submit_cell` accepts such a plan on the fake (`test/phase4_plan_finish.test.ts`), so the two validators appear to disagree. The line that raises the problem was not located.

## Unverified

- Real CI: whether any workflow starts this command for a `genesis/` or `plan/` branch (see `docs/v2/phase4-workflow-check.md`, section 1).
- The verdict job: its artifact downloads and its handling of an empty matrix in GitHub Actions. Only the local `aggregate` exit code was tested.
- Merge: no merge was attempted, and branch protection and the squash subject were not checked.
