# Wave H: source map and facts for New project

Final: no

| id | title | depends on | outputs |
|---|---|---|---|
| C-316 | Map the source files that New project would touch | none | docs/v2/checks/source-map.md |
| C-317 | Locate the engine rule that refuses a plan without cells/ | none | docs/v2/checks/missing-cells.md |
| C-318 | Check what the Worker installs and serves | C-316 | docs/v2/checks/worker-kit.md |
| C-319 | Owner checklist for the New project choices | C-317, C-318 | docs/v2/owner-steps-phase4-wave-h.md |
| C-320 | Plan wave I | C-319 | proposals/wave-i/PROPOSAL.md |

## Why this wave is small again

Every `Owner choice:` line in `docs/v2/decision-new-project.md` (NP-1 to NP-6, Q7) was still empty when this wave was planned. Cells never decide, so the New project form, install step, idea file, kit update and kit gate change are not planned. No build cell is planned either, because the documents read for this plan name no panel page, Worker entry or `init_blueprint` source file, so a build cell could not have a real read list. This wave produces the missing facts and nothing else.

## What each cell settles

- C-316 names the real source files (panel page, Worker entry, `init_blueprint`, `src/kit.ts`) and answers Q7 from source: does a New project button or page exist?
- C-317 finds the engine line that refuses a valid first plan when `cells/` is missing (open risk 5 in the findings) and says what a fix would touch. It changes no engine file.
- C-318 reads the Worker and answers, from source, whether `init_blueprint` installs `src/kit.ts` (NP-6) and whether `next_work` and the PROJECT block are served (F6).
- C-319 gives the owner one checklist of the facts only GitHub or the deployed Worker can show (public or private repo, branch protection, squash setting, token permissions), next to the choices they unblock.
- C-320 plans wave I from the filled choices.

## Assumptions

- The highest existing cell id is C-315 (this cell). If the validator reports otherwise, renumber.
- Nothing here edits a protected path or runs code.

## What the owner can do now

- Fill the `Owner choice:` lines in `docs/v2/decision-new-project.md`. Wave I plans the build from them.
- Run `docs/v2/owner-steps-phase4-wave-f.md`, then the checklist from C-319.

## What remains of phase 4 after this wave

New project itself, the kit gate change (after NP-1), the kit update path (after NP-2), the owner steps and the drill.
