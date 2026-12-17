# Wave I: facts and design for New project

Final: no

## Why there is no New project build cell

Every `Owner choice:` line in `docs/v2/decision-new-project.md` is empty, so NP-1 to NP-6 and Q7 are open. Cells never decide. This wave only does work that holds under any choice: close facts that source and tests can show, write the panel and route design with the choices left open, and give the owner a short list.

## Cells

| id | title | depends on | outputs |
|---|---|---|---|
| C-321 | Check how the gate treats a PR with no acceptance commands | - | docs/v2/checks/empty-matrix.md |
| C-322 | Test a first plan PR on a freshly installed base | C-312 and the older cells that own test/ | test/phase4_gate_command.test.ts, docs/v2/checks/gate-command.md |
| C-323 | Check the genesis start path | - | docs/v2/checks/genesis-start.md |
| C-324 | Check the unread panel files for New project | - | docs/v2/checks/panel-entry.md |
| C-325 | Propose the New project panel and route design | C-323, C-324 | docs/v2/proposal-new-project-panel.md |
| C-326 | Owner checklist after wave I | C-321, C-322, C-325 | docs/v2/owner-steps-phase4-wave-i.md |
| C-327 | Plan wave J | C-326 | proposals/wave-j/PROPOSAL.md |

## What remains of phase 4 after this wave

- The New project form and its install step, after NP-3, NP-4 and Q7.
- The kit gate condition in `src/kit.ts`, after NP-1. Update kit, after NP-2. Engine access, after NP-5. Kit text, after NP-6.
- The owner steps in `owner-steps-phase4-wave-f.md`, the drill, and the closing phase 4 report with the CONTINUE table update.

## Path note

`docs/v2/checks/source-map.md` lists no `engine/`, `test/` or workflow files. C-321 and C-322 take those paths from `phase4-report.md`, `proposal-new-project.md` and `decision-new-project.md`, which name them. If one is missing, the cell records it and does not guess.
