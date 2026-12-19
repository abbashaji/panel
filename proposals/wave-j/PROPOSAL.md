# Wave J: close phase 4 (Genesis and New project)

Final: no

Planned by cell C-333. Phase 4 is built (genesis, the New project route and form, the flow tests, the owner steps); what is left is closing evidence and the record. Three cells close gaps the phase 4 report lists as not verified, one writes the record, one gives the owner a close sheet, and the last plans wave K.

| id | title | depends on | outputs |
|---|---|---|---|
| C-334 | Check the gate workflows against the New project flow | C-332 | docs/v2/checks/phase4-close-check.md |
| C-335 | Test the gate command on a genesis branch | C-332 | test/phase4_gate_command_genesis.test.ts |
| C-336 | Test the gate command on a plan branch | C-332 | test/phase4_gate_plan.test.ts |
| C-337 | Phase 4 report and phase table update | C-332, C-187, C-301, C-307, C-334, C-335, C-336 | docs/v2/phase4-report.md, docs/v2/CONTINUE.md |
| C-338 | Phase 4 close sheet for the owner | C-337 | docs/v2/phase4-close.md |
| C-339 | Plan wave K, what remains after phase 4 | C-338 | proposals/wave-k/PROPOSAL.md |

C-334, C-335 and C-336 run in parallel and share no path.

## What this wave does not plan, and why

- **Owner drill results.** No drill result exists in the repository (the owner steps say nothing in them has been run), so no cell can record one. C-337 writes 'Not recorded' and C-338 tells the owner how to fill it in; wave K reads it.
- **Update kit button.** The brief asks for it only if more than two repositories exist. The documents read name two: panel and founder (the drill repository is deleted afterwards). Wave K plans it only if the owner records a larger count.
- **Phase 5 (Triage kind).** The phase table says 'not planned yet' and it is optional; wave K decides from the table.
- **Gate fixes.** C-335 and C-336 only test. A gate change merges on main but takes effect only when the owner moves the tag gate; any engine fault they find goes to feedback, not to a workaround.
- **Open feedback** (C-135, C-148, C-154, C-187, C-303) is cleared by the owner in the panel; no cell here touches it.

## Owner steps

None in this wave: no protected path is in any allowed_paths. The protected edits for New project (workflow trigger, merge subject, gate tag, release) are already in docs/v2/owner-steps-new-project.md. C-334 reports whether the live merge step already matches them.

## Notes for the reader

- Cell ids C-334 to C-339 assume C-333 is the highest id; the validator checks it at publish.
- C-337 edits files written by older merged cells (docs/v2/phase4-report.md, docs/v2/CONTINUE.md); if the plan validator asks for another dependency, add the older cell it names.
- C-335 and C-336 are only as exact as the gate code they read; where a rule or flag cannot be derived they stop with feedback instead of guessing.
