# Wave K: settle the phase 4 engine and preflight unknowns

Final: no

Planned by C-339 at base 2ce8857. Ids start at C-340 on the assumption that C-339 is the highest existing id; the validator checks this.

| id | title | depends on | outputs |
|---|---|---|---|
| C-340 | Check the engine for a change with no acceptance commands | C-339 | docs/v2/checks/phase4-engine-check.md |
| C-341 | Check the live preflight and validate-plan workflows against plan and genesis items | C-339 | docs/v2/checks/phase4-preflight-check.md |
| C-342 | Plan wave L, what remains after the wave K checks | C-340, C-341 | proposals/wave-l/PROPOSAL.md |

## Phase 4 drill

The section `## Drill results` of `docs/v2/phase4-report.md` says `Not recorded`. No failed step exists, so no fix is planned. The drill, the workflow edits, the gate tag, the release and the repository settings are the owner's, as set out in `docs/v2/phase4-close.md` and `docs/v2/owner-steps-new-project.md`. No new owner step is proposed in this wave, so no owner-steps document is written.

## What still leaves phase 4 open and a cell can settle

`docs/v2/checks/phase4-close-check.md` and `docs/v2/phase4-close.md` leave these open. Two of them are readable from the repository, so each gets a read-only check cell. Neither check changes a source, workflow, kit or test file, and neither decides anything.

- C-340: what the engine does for a change with no acceptance commands (the `runnable` and `matrix` outputs, and the `aggregate` result for an empty or partial results directory). The close check could not state this because `engine/gate.ts` was not read there.
- C-341: whether the live preflight workflow matches its `CELL_PREFLIGHT` template, whether it can be pointed at `plan/` and `genesis/` branches, and what `validate-plan.yml` covers. The close check did not read these files.

The cells only write findings. Any code fix or test that follows from them is planned in wave L (C-342), once the facts are known.

## Open items only the owner can settle

These need GitHub, the deployed Worker or a real run, so no cell is planned for them: the squash subject GitHub uses without `--subject`, what `download-artifact` does when no `acc-*` artifact exists, which commit the tag `gate` points to, the repository settings (Actions, squash merge, token scopes, branch protection), which kit the deployed Worker installs, and whether `abbashaji/panel` is public. The `founder` repository is outside this repository.

## Not planned, and why

- Phase 5 (Triage kind replaces the Steward): the phase table of `docs/v2/CONTINUE.md` still says `not planned yet`, and `docs/v2/decisions.md` holds OD-3 only. I read OD-3 as the direction (phase 5, after planning exists), not as the owner's go-ahead to start it, and `design-brief.md` calls phase 5 optional and its least certain item. If the owner means OD-3 as the go-ahead, one line recorded in `docs/v2/decisions.md` lets wave L plan it.
- Update kit button: it is planned only if the owner recorded a repository count above two in `docs/v2`. None of the eight files this cell was told to read records a count. I did not search the rest of `docs/v2`, because the cell limits reading to the files it names.
