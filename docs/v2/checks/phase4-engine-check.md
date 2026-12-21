# Phase 4 engine check: a change with no acceptance commands

Written in cell C-344 at base b714622. Read-only: nothing is decided or proposed and no source, workflow, kit or test file was changed. Nothing was run; every statement comes from reading the files named. **UNVERIFIED** = not seen in the files read.

## Zero acceptance commands

How the values are made (all branch kinds):

- `cmds` is `acceptanceCmds(cell)` when the static check returns a cell, otherwise `[]` (engine/gate.ts:173).
- `runnable = !problems.length && cmds.length > 0` (engine/gate.ts:180). With no commands it is `false`, with or without problems.
- `matrix` lists indexes only when `runnable` is true (engine/gate.ts:182). The line appended to the github-output file is `matrix={"index": []}` followed by `runnable=false` (engine/gate.ts:183). It is written only when `--github-output` is given (engine/gate.ts:179).
- `--mode check` returns 0 whether or not there are problems (engine/gate.ts:187).

Branch dispatch: `genesis/I-NNN` goes to `genesisCheck` (engine/genesis_gate.ts:72-81), `plan/W-NNN` to `planCheck` (engine/plan_gate.ts:125-134), every other branch to `staticCheck` (engine/gate_core.ts:70 onward).

| Branch | `matrix` | `runnable` | Why, and what else holds |
|---|---|---|---|
| `cell/C-NNN` | `{"index": []}` | `false` | When the cell is found (engine/gate_core.ts:93-94), `validate` runs (engine/gate_core.ts:97-98). A cell with no usable command gets either `missing 'acceptance'` (src/plan.ts:410-412) or `acceptance needs at least one command` (src/plan.ts:423-425), so `problems` is not empty. Only the first 3 plan errors are copied, each as `plan invalid: ...` (engine/gate_core.ts:98). When the cell is not found, the cell is null (engine/gate_core.ts:94) and there is a problem as well (engine/gate_core.ts:88-91). `acceptanceCmds` counts non-blank strings and non-blank `cmd` values (src/plan.ts:191-199). |
| `plan/W-NNN` | `{"index": []}` | `false` | `planCheck` (engine/plan_gate.ts:70-122) returns `cell: null` (for example lines 80 and 121), so `cmds` is `[]`. `problems` can be empty. |
| `genesis/I-NNN` | `{"index": []}` | `false` | `genesisCheck` returns `cell: null` (engine/genesis_gate.ts:37, 45 and the end of the function, before line 71), so `cmds` is `[]`. `problems` can be empty. |

What the workflow does with this: `accept` runs only when `runnable == 'true'` (.github/workflows/cell-checks.yml:104), so it does not run here. `verdict` needs `plan` and `accept` and has `if: always()` (cell-checks.yml:171-172). It runs `--mode aggregate` with `continue-on-error: true` (cell-checks.yml:211-216). A step outcome of `success` leads to the merge step when `inputs.merge` is set (cell-checks.yml:234-235). Any other outcome leads to the failure comment when a PR number is set (cell-checks.yml:231-233) and fails the job (cell-checks.yml:253-255).

## Aggregate with missing results

Code path: `aggregate` (engine/gate.ts:136-154) reads every `*.json` below the results directory; a missing directory yields none (engine/gate.ts:96-119). A file that is not valid JSON is skipped (engine/gate.ts:143-144), and so is a value that is not an object with `index` and `rc` (engine/gate.ts:147-148). It calls `summarize` with `acceptanceRan = true` (engine/gate.ts:151), writes the text to stdout and to `--summary` (engine/gate.ts:152), and returns 0 for pass, 1 for fail (engine/gate.ts:153).

**A missing result counts as a failure** when there are no static problems: every index from 0 to the command count minus 1 with no result is put in `missing` (engine/gate_core.ts:151), and a non-empty `missing` gives FAIL (engine/gate_core.ts:152). When there are static problems the missing list is not built, and the verdict is FAIL because of the problems (engine/gate_core.ts:151-152).

| Results directory | Static problems | Exit | Summary text |
|---|---|---|---|
| no files, 1 or more commands | none | 1 | `FAIL <label>`, then `- acceptance command #<i> produced no result (job crashed or was cancelled)` for each command |
| some indexes only | none | 1 | `FAIL <label>`, the failed results if any, then the same line for each index without a result |
| no files or some | 1 or more | 1 | `FAIL <label>`, up to 10 `- <problem>` lines, the failed results if any; no missing-result lines |
| no files, 0 commands | none | 0 | `PASS <label> (acceptance 0/0)` |
| no files, 0 commands | 1 or more | 1 | `FAIL <label>` and the problem lines |

Sources for the text: engine/gate_core.ts:153 (heading and problems), 155-158 (failed results), 159 (missing), 160 (cut to at most 35 lines), 162-163 (PASS). The label is the id, or the branch name when there is no id (engine/gate.ts:174).

Applied to the branch kinds: a `plan/` or `genesis/` change with no static problems has 0 commands, so by the code above aggregate exits 0 with `PASS <id> (acceptance 0/0)`. A `cell/` change with no commands has a static problem (first section), so it exits 1.

## Not verified

Not read, or not run:

- How `readCells` loads a cell file with no acceptance, and how changed files are listed: `engine/io.ts` (and `loadCells` in `src/plan.ts`).
- The plan and genesis content rules that decide whether `problems` is empty: `src/plan_bundle.ts`, `src/genesis.ts`.
- What the existing tests run: `test/phase4_gate_command_genesis.test.ts` and `test/phase4_gate_plan.test.ts` run `node engine/gate.ts` in the default mode `all` without `--run-acceptance`, on `genesis/I-001` and `plan/W-001` branches (the plan file also once with `--preflight`), and assert exit status and some output text. Neither covers `--mode check`, `--github-output`, `--mode aggregate`, `--mode run-one`, a results directory, or a `cell/` branch. Whether another test covers these: the rest of `test/`. A run of the two modes on a change with no commands would settle the first two sections by execution.
- Whether these tests pass at this base: a CI run.

Only GitHub or a real run can show:

- Which engine runs: the workflow calls `gate/engine/gate.ts` from `refs/tags/gate`, not from this base. The commit the tag points to settles it (`git ls-remote` or the Actions log).
- What `download-artifact` with `pattern: acc-*` does when no artifact matches, and whether the `results` directory then exists (an Actions run). The engine accepts a missing directory (engine/gate.ts:96-119).
- That GitHub skips `accept` without expanding the empty matrix, and still starts `verdict` (an Actions run).
- That a real `plan/` or `genesis/` PR reaches the merge step (an Actions run; repository merge and permission settings).
