# Findings for the New project decisions

For the owner. This reports what two checks change. It decides nothing and fills no choice.
To choose, use the `Owner choice:` lines in `docs/v2/decision-new-project.md`.

Sources: `docs/v2/checks/gate-command.md` (C-312, "GC") and `docs/v2/checks/empty-repo.md` (C-313, "ER").
Both ran locally on fixtures. Neither ran real CI or merged a PR.

## NP-1: gate shape

The sheet left two engine questions open. The local command answers them as follows.

- Genesis branch and title: a valid `genesis/I-001` PR with title `genesis(I-001): an idea` is accepted. A title without that prefix is refused by `aggregate` and `all` (GC).
- Plan with no acceptance commands: a plan whose planned cell has no `acceptance` is refused (GC).
- Commands run: none for an accepted genesis or plan PR. The planned cell's own command is not run at plan time (GC).

New finding:

- A valid first plan is refused when the trusted checkout has no `cells/` directory, and accepted when `cells/.gitkeep` is there (GC). GC records this as looking wrong and did not fix it.

What this means for the options:

- G1: the engine questions no longer stand in the way locally. The first plan PR still needs `cells/` present on the base, or an engine change.
- G2, G3: the checks did not test a workflow shape, so they add nothing for or against either.
- `check` exits 0 even with problems. A gate must take its verdict from `aggregate` or `all` (GC).

## Install step

- Graph validation passes with no `cells/` folder, an empty one, or one holding only `_TEMPLATE.yaml` (ER).
- So validation passing does not show that the first plan PR will pass: the plan gate refused a base with no `cells/` (GC).
- Git does not track empty folders (ER). The install commit needs a file under `cells/` for the folder to exist.
- ER notes the kit installs `cells/_TEMPLATE.yaml` (proposal F1). That may be enough for the plan gate, but GC tested only `.gitkeep`.
- `submit_cell` accepts on the fake a plan that the gate refuses without `cells/`, so the two validators appear to disagree (GC).

## Open risks

1. Real CI: no check shows that any workflow starts the gate for `genesis/` or `plan/` branches (GC).
2. The verdict job's artifact downloads and empty-matrix handling in GitHub Actions are untested (GC).
3. Merge, branch protection and the squash subject were not checked (GC).
4. The plan gate with only `cells/_TEMPLATE.yaml` on the base was not tested.
5. The line in the engine that refuses the missing `cells/` was not located (GC).
6. ER ran this branch's engine, not the engine at tag `gate` that the kit's workflows check out.
7. The `validate-plan` workflow was neither read nor run (ER).
8. What the kit or the deployed Worker really installs was not tested, and no install commit was pushed to a new repository (ER).

NP-2 to NP-6 and Q7: the two checks were not aimed at them and answer none of them.
