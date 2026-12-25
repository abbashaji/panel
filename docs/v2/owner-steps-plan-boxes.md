# Plan boxes: owner steps

Owner-only. Do the steps in this order. The admin key is only ever typed into the panel, never into a chat or a file.

## Before you start

- `main` is green.
- C-400 is merged. It must be on `main` before you release the Worker with `scripts/release.sh`: it makes the panel's Clear feedback work without a Steward session. Without it Clear feedback answers `NOT_STEWARD` and that step of the trial below fails.

## 1. Update the launcher on every PC

On a PC with the repository and the .NET 8 SDK, in PowerShell, on an up-to-date `main`:

```powershell
git pull
.\launcher\build-install.ps1
```

This tests, builds into `launcher\out` and runs `launcher/install.ps1`, which registers `blueprint://`.

On a PC without the SDK: copy the `launcher\out` folder and `launcher\install.ps1` to it (it needs the .NET 8 Desktop Runtime), then run `.\install.ps1 -ExePath <full path to blueprint-launcher.exe>`.

An old launcher rejects `W-001` links, so do not skip a PC.

## 2. Update the userscript to 1.2.0

Needed in every browser profile that uses the legacy engine (`autoSendEngine` = `userscript`). The built-in auto-send needs no userscript.

In the userscript manager replace the Blueprint auto-send script with `web/public/blueprint-autosend.user.js` from `main` (the panel still serves the old copy until step 3). It does not update itself. Check that the version shows 1.2.0.

## 3. Release the Worker

1. If New project is not released yet, do the edits and the `gate` tag move in `owner-steps-new-project.md` first.
2. Tag the next free version on the green `main` commit (`git tag -l`; expected `v1.3.0`), push the tag and check it out.
3. In Git Bash or WSL: `bash scripts/release.sh`.

Roll back: check out the previous release tag and run the same script.

## Trial

1. In the panel create a new test project for an empty test repository (checklist in `owner-steps-new-project.md`).
2. Press Start for genesis. After its PR merges, approve intent I-001 in the Inbox.
3. The box `W-001` appears above the graph as "Ready to plan". Press its Start and choose a browser and profile in the launcher.
4. So that there is a feedback to clear: with Auto-send off, add this line to the prompt before you send it: `Before writing the plan, ask me one question with cell_signal feedback, then stop.`
5. Check that the chat begins with `CLAIMED W-001`. When it stops, the box shows "Needs you". Click the box and read the question.
6. Type the admin key and press Clear feedback. The box shows "Ready to plan" again.
7. Press Start again. The new chat begins with `RESUME W-001` and shows the open question. Type your answer in that chat.
8. After the plan PR merges the box shows "Waiting for approval". Record the result, then delete the test repository.

## How to answer a plan's question

The question is in the box "Needs you". Choose one:

- **The answer changes what you want.** Change the intent, approve the new version in the Inbox, then clear the feedback (the plan stays blocked until you do) and press Start.
- **The intent is right, the planner only needs a detail.** Clear the feedback, press Start and type the answer in the new chat. The answer is not stored anywhere else.
