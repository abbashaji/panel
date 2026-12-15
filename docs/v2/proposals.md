# Proposals: planning as an ordinary cell

The owner never mints a code or pastes a prompt to get the next wave planned. Planning is an ordinary cell run by any fresh chat. Its output is a PROPOSAL in the repo, and the owner publishes it with one button in the panel. This file is the contract that the validator, the state API and the panel build on.

## Directory layout

`proposals/<wave>/` (`<wave>` is a slug such as `wave-b`) holds `PROPOSAL.md` and one cell file per proposed cell, named `<cell id>.yaml`.

`PROPOSAL.md` starts with `# <title>`, has a line `Final: yes` or `Final: no`, then a markdown table of the cells with the columns id, title, depends on, outputs.

Proposal files are inert data: nothing executes from them. Only publishing turns them into cells.

## Status

Status is computed from git, never stored:

- `proposed`: none of the cell ids exist in `cells/`.
- `published`: all of the cell ids exist in `cells/`.
- `partial`: some but not all exist.

## Validation

The rules of `engine/validate_proposal.ts`:

1. Every file is named after its cell id.
2. Ids are new and greater than every existing cell id.
3. At most 12 cells.
4. The existing plan plus the proposal validates with the normal plan rules.
5. `allowed_paths` never touch protected paths.
6. Every cell has acceptance commands.
7. Unless `Final: yes`, the LAST cell (highest id) has a title starting `Plan wave`, so the loop continues without the owner.

## State field

`GET /panel/api/state` gains an optional `proposals` array. It is absent when there are no proposals.

```
proposals: [{
  wave, title, final, status, tree_sha,
  cells: [{ id, title, after, outputs, allowed_paths, commands }]
}]
```

`tree_sha` is the git tree sha of `proposals/<wave>` on main.

## Publish action

`POST /panel/api/proposals/publish` with `{repo, wave, tree_sha, admin_key}`.

- `admin_key` is compared timing-safe and is never stored or logged.
- Refused when `tree_sha` no longer matches main: the owner must review what is published.
- Re-validates against current main (see Validation).
- Publishes through the existing `publishPlan`.
- Answers with its text result.

Publishing authorises commands that run in CI. The panel dialog therefore shows every cell, every allowed path and every acceptance command before the key is asked.

## Planning protocol

A planning cell does the following:

1. Read `docs/v2/CONTINUE.md`, `docs/v2/decisions.md`, `docs/v2/design-brief.md` and the previous phase report.
2. Plan one wave of at most 10 cells plus the closing `Plan wave` cell.
3. Make every cell self-sufficient: goal, read list, `allowed_paths`, at most 8 outputs, and acceptance runnable by a plain shell on the CI runner, since agents have no shell.
4. Parallel cells never share paths. A cell that touches a file already owned by an older merged cell must depend on it (the plan validator reports this).
5. Never put protected paths in `allowed_paths`.
6. Cells never decide. Open choices become proposal or decision cells.
7. Ids start after the highest existing id.
8. Write the files under `proposals/<wave>/` and run nothing else.
9. The closing cell's goal repeats this protocol for the next wave.

The owner then reads `PROPOSAL.md` and clicks Publish in the panel.
