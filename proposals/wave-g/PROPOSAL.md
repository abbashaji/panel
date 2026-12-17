# Wave G: phase 4 checks before New project

Final: no

| id | title | depends on | outputs |
|---|---|---|---|
| C-312 | Check the gate command on genesis and plan branches | merged cells that own test/ | test/phase4_gate_command.test.ts, docs/v2/checks/gate-command.md |
| C-313 | Check graph validation on a repo with no cells | merged cells that own test/ | test/phase4_empty_repo.test.ts, docs/v2/checks/empty-repo.md |
| C-314 | Findings for the New project decisions | C-312, C-313 | docs/v2/decision-new-project-findings.md |
| C-315 | Plan wave H | C-314 | proposals/wave-h/PROPOSAL.md |

## Why this wave is small

Every `Owner choice:` line in `docs/v2/decision-new-project.md` (NP-1 to NP-6, Q7) is empty. The New project form, install step, idea file, kit update and kit gate change all depend on those choices, so none is planned. This wave closes risks that do not depend on them.

## What the owner can do now

- Fill the `Owner choice:` lines in `docs/v2/decision-new-project.md`. Wave H plans the build from them.
- Answer Q7 by looking in the panel: does a New project button or page exist? No cell is planned for it, because the documents read for this plan name no panel source file.
- Run `docs/v2/owner-steps-phase4-wave-f.md`.

## What remains of phase 4 after this wave

New project itself, the kit gate change (after NP-1), the kit update path (after NP-2), the owner steps and the drill.
