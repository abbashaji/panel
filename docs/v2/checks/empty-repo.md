# Check: graph validation on a repository with no cells

Cell C-313. Question from `docs/v2/proposal-new-project.md` section 1.2, point 5. This records behaviour and decides nothing.

Command: `node engine/validate_graph.ts --root <tmp> --waves`, where `<tmp>` holds a one-line `blueprint.yaml` (`project: demo`) and no cell files. Test: `test/phase4_empty_repo.test.ts`.

| Layout | Exit status | stdout | stderr |
|---|---|---|---|
| no `cells/` folder | 0 | `OK: 0 cells, 0 warning(s)` | empty |
| empty `cells/` folder | 0 | `OK: 0 cells, 0 warning(s)` | empty |
| `cells/` with only `_TEMPLATE.yaml` | 0 | `OK: 0 cells, 0 warning(s)` | empty |

The test sets `NODE_NO_WARNINGS=1`, so Node's own warnings are not part of the result.

`--waves` adds no `wave` lines: `main` returns early when there are no cells, a path the source comments mark as a deliberate deviation from the Python oracle. The third row is an addition to the cell's two layouts, because the kit installs that file (proposal F1). Git does not track empty folders, so a pushed commit cannot carry an empty `cells/`.

## Still unverified

- The `validate-plan` workflow was neither read nor run, including its checkout and dependency steps.
- The test runs the engine on this branch, not the engine at tag `gate` that the kit's workflows check out.
- The `blueprint.yaml` and `_TEMPLATE.yaml` here are stand-ins, not the files the kit or the deployed Worker installs.
- No install commit was pushed to a new repository.
