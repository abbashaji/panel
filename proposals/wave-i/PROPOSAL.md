# Wave I: build New project

Final: no

## Basis

All owner choices of `docs/v2/decision-new-project.md` are filled and recorded in `docs/v2/decisions.md` (accepted 2026-12-12): G1 (one gate for `cell/`, `plan/`, `genesis/`; the merge passes `--subject <PR title>`), U1 (kit updates by hand, `founder` migrated once by hand, no Update kit button), N1 (the idea verbatim in `intents/I-001.md`, 4 KB cap, the install commit includes `cells/.gitkeep`), P1 (the owner creates the empty repository and adds it to the token; New project does not ask for the admin key again). Engine access needs no build: `abbashaji/panel` is public. `src/kit.ts` is current. No New project button exists yet; the form is new and reuses the genesis start card.

This wave is planned against `main`. The deployed Worker is still v1.1.0 until the owner releases the next version, so nothing below is live until the owner releases it and moves the gate tag (see the owner steps cell).

## Cells

| id | title | depends on | outputs |
|---|---|---|---|
| C-323 | Check the real paths and facts the New project build needs | C-184, C-185, C-188, C-190, C-320, C-321 | docs/v2/checks/build-map.md |
| C-324 | Kit template: one gate for cell/, plan/ and genesis/, and merge with --subject | C-323 | src/kit.ts, test/new_project_kit.test.ts |
| C-325 | Engine rule: the owner's words in intents/I-001.md stay unchanged and within 4 KB | C-323 | engine/genesis_gate.ts, src/genesis.ts, test/new_project_intent_rule.test.ts |
| C-326 | Install commit can carry extra files | C-323 | src/engine.ts, test/new_project_install.test.ts |
| C-327 | Genesis is offered for a seeded, unapproved intent | C-323 | src/next_work_genesis.ts, test/new_project_genesis_offer.test.ts |
| C-328 | Worker action: install the kit, the intent and cells/.gitkeep in one commit | C-325, C-326, C-327 | src/new_project.ts, test/new_project_action.test.ts |
| C-329 | Panel route POST /panel/api/new-project | C-328 | src/panel/owner_routes.ts, test/new_project_route.test.ts |
| C-330 | Panel New project form reusing the genesis start card | C-329 | web/src/inbox/new_project_model.ts, web/src/inbox/api.ts, web/src/inbox/NewProject.tsx, web/src/inbox/InboxLauncher.tsx, test/new_project_model.test.ts |
| C-331 | Flow test from form body to an accepted genesis PR | C-324, C-325, C-327, C-328 | test/new_project_flow.test.ts |
| C-332 | Owner steps document: protected edits, checklist, drill | C-324, C-325, C-330, C-331 | docs/v2/owner-steps-new-project.md |
| C-333 | Plan wave J | C-332 | proposals/wave-j/PROPOSAL.md |

C-324, C-325, C-326 and C-327 run in parallel after C-323; their paths are disjoint. C-331 runs in parallel with C-329 and C-330.

## Where each part of the request is planned

- Kit template change for G1 and `--subject`: C-324.
- Engine rule for `intents/I-001.md` (unchanged, 4 KB): C-325.
- Worker action (install commit with kit, intent and `cells/.gitkeep`, then genesis start): C-326, C-327, C-328, C-329.
- Web form reusing the genesis start card: C-330.
- Tests: one test file in every build cell, plus the flow test C-331. Web rendering is not run by CI (no verified web test command); the owner drill checks it.
- Protected files (`.github/workflows/*`, `blueprint.yaml`): no cell writes them. Every such change is an exact owner step in C-332, together with the short owner checklist for GitHub facts (branch protection and required checks on a new repository, token grants).

## Risks the cells will show

- `next_work` is documented to offer genesis to a repository with no cells and no intent, but N1 installs an intent. C-323 records how the code behaves; C-327 makes the offer work for a seeded, unapproved intent.
- Paths of engine, test and web files that `docs/v2/checks/source-map.md` does not list come from `phase4-report.md` and the source map text. C-323 confirms them. The path `src/next_work_genesis.ts` is inferred from the import at `src/tools.ts:13`; if C-323 shows another path, C-327 reports it by feedback and does not guess.
- Files this wave edits were created by older merged cells. Every build cell depends on C-323, which depends on C-184, C-185, C-188 and C-190 (older cells whose paths cover src/, test/ and web/src/inbox/, named by the validator) and on C-320 and C-321. The validator passed with these edges.
- Engine changes (C-325) take effect only when the owner moves the tag `gate`.

## What remains after this wave

Owner drill and release of v1.2.0; migrating `founder` by hand (U1); the phase 4 closing report and the `CONTINUE.md` table update. The Update kit button waits until more than two repositories exist. C-333 plans these as wave J.
