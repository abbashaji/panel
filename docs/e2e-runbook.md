# End to end runbook

Test the whole Blueprint system (Worker, panel, cell chats, Steward, Windows launcher) on a fresh GitHub test repo. Do this on a throwaway repo, never on a real project.

Each step ends with an **Expected** checklist. Tick every box before going on. If one fails, stop and note the step number.

## 0. What this runbook could not verify

This runbook was written by a cell chat that has no real GitHub, no real browsers and no Windows machine. These parts are written from `docs/panel-contracts.md` and `docs/deploy.md` and are **unverified**:

- The exact names and arguments of `cell_help`, `cell_note`, `cell_sync`, `cell_clear` and `cell_fix` (they exist since C-061). Read each tool's description in the chat before using it; where this runbook says what to pass, treat it as a hint.
- How the Worker learns which repo to use. `docs/deploy.md` does not say. Every call passes `owner/name`, and `GITHUB_TOKEN` must be able to reach the test repo; if your Worker has a default repository setting, point it at the test repo.
- The name of the steward field in `GET /panel/api/state`. The contract file does not list it. The smoke script reads `state.steward` (override with `STEWARD_FIELD`).
- The exact JSON field that carries the Release answer. The smoke script reads `status` and expects `UNRESERVED` for a cell that was only reserved and `RELEASED` for a running cell (contract after C-069); in both cases the next state has no `reservedBy`.
- The panel text for the steward states ('Needs steward', 'Steward released') is taken from the cell text, not from a screenshot.
- Everything on Windows: the launcher, icons, browser profiles, `startmany`, the `blueprint://` registry entry, the confirm window and the firewall test. Without a real Windows PC with Chrome and Edge, step 12 stays unverified.
- Starting three chats within one minute (step 8) and the real 60 minute lease expiry (step 10) need real claude.ai chats and real waiting time.
- The sample plan has five cells, not six: the spec gap sits in E-003 (a parallel cell) and the path gap in E-004 (also parallel), so E-005 is the integration cell.

## 1. Prerequisites

- Node 18 or newer, `npm`, `git`, and a Cloudflare account (`npx wrangler login` done).
- A GitHub account that can create a repo, and a `GITHUB_TOKEN` with access to the test repo.
- Claude chats you can open (claude.ai) with the Blueprint connector (the `kit` tools) enabled. For step 8 you need three browsers or browser profiles.
- Windows 10 or 11 for step 12 only.
- These secrets, kept in a password manager and never pasted into a chat: `GITHUB_TOKEN`, `ADMIN_TOKEN`, `MCP_AUTH_TOKEN`, `PANEL_TOKEN` (see `docs/deploy.md`).

## 2. Create the test repo

1. On GitHub create an empty repo, for example `<you>/panel-e2e`. Private is fine. Tick "Add a README" so `main` exists.
2. Make sure `GITHUB_TOKEN` can read and write this repo (contents and pull requests).

**Expected**

- [ ] The repo exists and `main` has one commit.
- [ ] `GITHUB_TOKEN` can write to it.

## 3. Deploy the Worker

1. In a clone of this repo (the Worker source) log in: `npx wrangler login`.
2. Set the four secrets once: `npx wrangler secret put GITHUB_TOKEN`, then `ADMIN_TOKEN`, `MCP_AUTH_TOKEN`, `PANEL_TOKEN`.
3. Point the Worker at the test repo (see section 0, the repo setting is unverified).
4. Deploy with `bash scripts/release.sh` (or `.\scripts\release.ps1` on Windows PowerShell). See `docs/deploy.md`.
5. Note the printed panel path `<worker-url>/panel/`.

**Expected**

- [ ] The script ran `npm ci`, `npm test`, the web build, the secret check and `wrangler deploy` without a FAIL.
- [ ] It printed `<worker-url>/panel/`.
- [ ] Opening that URL shows the panel login page.

## 4. init_blueprint from a chat

1. Open a new chat with the Blueprint connector.
2. Ask it to call `init_blueprint` for `<you>/panel-e2e` (it installs Blueprint into a repo that has none).
3. If the test repo already has Blueprint, first ask for `init_blueprint` with `upgrade:true` so it gets the current gate (a fresh repo gets the kit embedded in the Worker).
4. Give it nothing else to do.

**Expected**

- [ ] The chat reports success.
- [ ] On GitHub `main` now has `BLUEPRINT.md` and the Blueprint workflows.
- [ ] No cell exists yet.
- [ ] On an existing test repo, `init_blueprint` with `upgrade:true` was run first.

## 5. Publish the sample plan

The five sample cells are in `docs/e2e/`. Their ids `E-001` to `E-005` are placeholders. Rename them to the id scheme of the test repo (for example `C-001` to `C-005`) **in the file name, in `id:`, and in every `after:` list**:

| Sample | Example |
| --- | --- |
| E-001 skeleton, adds hello.txt | C-001 |
| E-002 parallel A | C-002 |
| E-003 parallel B, missing contract | C-003 |
| E-004 parallel C, needs a file outside allowed_paths | C-004 |
| E-005 integration, after all | C-005 |

Bash example (run in a copy of `docs/e2e/`):

```bash
mkdir -p out/cells
for f in E-00*.yaml; do
  n=${f#E-}
  sed 's/E-00/C-00/g' "$f" > "out/cells/C-$n"
done
```

This writes `out/cells/C-001.yaml` to `C-005.yaml` with every `E-00` replaced by `C-00`. If the test repo already uses those ids, pick another prefix and number range, and change `after:` to match. A text editor search and replace works as well.

Then, in a chat, ask it to call `publish_plan` with the five cells (it needs the `ADMIN_TOKEN` as `admin_key`; type it yourself when asked, never put it in a prompt you save).

**Expected**

- [ ] `publish_plan` says the cells were added.
- [ ] `cells/C-001.yaml` to `cells/C-005.yaml` exist on `main`.
- [ ] The sample plan has no cycle: C-001 first, C-002 to C-004 after it, C-005 last.

## 6. Open the panel

1. Open `<worker-url>/panel/`, log in with `PANEL_TOKEN`, choose the test repo.

**Expected**

- [ ] The graph shows five cards left to right: C-001, then C-002 to C-004, then C-005.
- [ ] C-001 is ready (yellow). The other four are waiting (grey).
- [ ] The bottleneck banner is not shown, or points at C-001 (it blocks four cells).
- [ ] The counts in the sidebar are ready 1, waiting 4.
- [ ] Every status has an icon and a text label, not only a color.

## 6a. Check the panel header

Stay on the panel from step 6 and reload it once.

**Expected**

- [ ] The page loads without an error and shows the repo name `<you>/panel-e2e`.
- [ ] The Steward chip is visible.
- [ ] The **Run ready** button is visible.
- [ ] No replaced cells are listed (none of the ids in `REPLACED_IDS`, default `C-052` and `C-058`).

## 7. Run the smoke script

The script needs Node 18, no packages. It prints no secret. Set the variables in your shell (do not put them in a file that is committed):

```bash
export WORKER_URL=https://<your-worker>.workers.dev
export PANEL_PASSWORD=...   # PANEL_TOKEN
export REPO=<you>/panel-e2e
export ADMIN_KEY=...        # ADMIN_TOKEN, optional: without it the release checks are skipped
node scripts/e2e-smoke.mjs
```

PowerShell: `$env:WORKER_URL = '...'` and so on, then `node scripts/e2e-smoke.mjs`.

Optional variables: `CELL_ID` (reserve this cell instead of the first ready one), `REPLACED_IDS` (default `C-052,C-058`, ids that must not appear in the state), `STEWARD_FIELD` (default `steward`).

The script checks: an unauthenticated state call gives 401, login and the cookie flags, the state shape and counts, replaced cells absent, `steward.status` is one of `none`, `active`, `expired`, `released`, reserve then `reservedBy` visible within 3 seconds, release then no `reservedBy` and a new status within 10 seconds. The release answers `UNRESERVED` for a cell that was only reserved and `RELEASED` for a running cell. The reserve step needs a ready cell: when none is ready it prints SKIP with the reason, not FAIL.

**Expected**

- [ ] A table with PASS on every row, exit code 0 (`echo $?` prints 0).
- [ ] Without `ADMIN_KEY` the two release rows say SKIP, not FAIL.
- [ ] When no cell is ready the reserve rows say SKIP with the reason, not FAIL.
- [ ] No password or key appears in the output.
- [ ] A FAIL on the steward row means the field name differs (see section 0), not that the Worker is broken.

## 8. Start three cell chats

Start the skeleton first, then the three parallel cells together.

1. In the panel select C-001 and press Start (double click works too). Without the launcher, open a new chat and paste the prompt from `docs/panel-contracts.md` section 4.2 with `cell_id=C-001`. Press Send yourself.
2. Wait for C-001 to turn green (merged). The panel polls every 5 seconds.
3. C-002, C-003 and C-004 are now ready. Open three browsers or profiles, logged in to claude.ai. In the panel press **Run ready** and choose one profile per cell (needs the Windows launcher, section 12). Without the launcher, start three chats by hand, one per cell, each with its own `cell_id`.
4. Press Send in each chat. Start all three chats within one minute and check that three cards show Running at the same time (screenshot or note). Each chat starts with its CLAIMED line.

**Expected**

- [ ] C-001 goes ready, running, done. `hello.txt` is on `main`.
- [ ] Three cells show running at the same time, each with its own lease bar (screenshot or note, chats started within one minute).
- [ ] Each chat's first line is `CLAIMED C-00N base=... repo=...`.
- [ ] While a cell is only reserved (before Send) the card shows it as reserved and nobody else can start it.
- [ ] C-002 merges. C-003 and C-004 do not finish yet (steps 9 and 10).

## 9. Stale branch, spec gap and path gap: watch them heal

The tools `cell_help`, `cell_note`, `cell_sync`, `cell_clear` and `cell_fix` come from C-061. Read their descriptions in the chat first (section 0).

**9a. Spec gap (C-003).** The cell text refers to a contract it does not list. The chat must not guess.

- The chat reports the gap with `cell_note`.
- You answer in the cell with the text under "What to answer when the chat asks" below. Add it as a contract to the cell (`cell_fix`, or edit `cells/C-003.yaml` on `main`), then clear the note (`cell_clear`) so the chat can go on.

**Expected**

- [ ] The panel shows C-003 as needing attention: the label is **Needs steward** (status id `needs_human`), not silently stuck.
- [ ] After your answer the chat continues, writes `parts/b.txt` with `b`, and C-003 merges.

**What to answer when the chat asks.** The sample cell E-003 is deliberately unspecified and does not contain the answer. When the chat asks about the missing line format, answer: the line is just the letter `b`.

**9b. Path gap (C-004).** The goal needs `manifest.txt`, which is outside `allowed_paths`.

- The chat cannot write `manifest.txt` and asks for help with `cell_help`.
- The healing path should now go through `cell_help` (problem class `stale_dependency` or `outside_cell`) and `cell_fix` with kind replace (add `manifest.txt` to `allowed_paths` and `outputs`), without a human Steward. If a Steward was needed, the owner writes that down as a finding in the results sheet.

**Expected**

- [ ] The chat does not write outside `allowed_paths`.
- [ ] After `cell_fix` the chat writes `parts/c.txt` and `manifest.txt`, and C-004 merges.

**9c. Stale branch.** While a cell is still running, push one unrelated commit to `main` (on GitHub, create a file `notes.txt` and commit it). The running cell's branch is now behind.

- The chat (or the Steward) brings the branch up to date with `cell_sync`.

**Expected**

- [ ] The chat does not run git itself; it uses `cell_sync`.
- [ ] The branch contains the new `main` commit afterwards and the cell still merges.
- [ ] When C-002, C-003 and C-004 are merged, C-005 becomes ready, runs (start it as in step 8) and merges. `result.txt` has four lines: `hello`, `a`, `b`, `c`.

## 10. Kill a chat and resume

Use a cell that is running and has made at least one commit.

1. Close the chat tab. Do not release it.
2. The lease is 60 minutes. To test the real expiry wait until the card shows lease expired (red, `expired`). Shortcut that tests Release instead: press **Release** on the card, type `ADMIN_TOKEN` when asked, and read the confirm text (it names the exact git write).
3. Press Start (or double click) on the card.

**Expected**

- [ ] The card shows **Ready to resume** (expired) or ready again after Release. Record the attempts counter before and after (unchanged or one higher).
- [ ] The new chat's first line is `RESUME C-00N base=... repo=...` (record that first line) and it goes on from the last commit's `next:`.
- [ ] Record whether the old chat, when you reopen it, reports `CONFLICT` and stops.

## 11. Steward: start and release

Use this on a spare cell that is stuck (for example a cell you left in step 9b without `cell_fix`).

1. Open a new chat and tell it: "You are the Steward for `<you>/panel-e2e`." Type the `ADMIN_TOKEN` when it asks for `admin_key` (never write it in the prompt that you save).
2. It starts with `steward_next` and follows its briefing.
3. Reload the panel and rerun `node scripts/e2e-smoke.mjs`.
4. When done, tell the Steward to give up the role (`steward_release`, with handoff if work is left).

**Expected**

- [ ] The panel and the state show a steward and its status while it runs.
- [ ] The Steward repairs or hands over the stuck cell and leaves a short note on it.
- [ ] After `steward_release` the panel header shows **Steward released** and the state field `steward.status` is `released`, and the smoke script still passes.

## 12. Windows launcher check

On a Windows PC with Chrome and Edge (at least two profiles in one of them):

1. Run `.\launcher\build-install.ps1` (see `docs/deploy.md`).
2. In the panel press Start on a ready cell.
3. Create a new browser profile, then press Start again.
4. In the panel select three ready cells and press Run ready (`startmany`).
5. Merge a cell and start another one (the panel sends `sync`).
6. Block the launcher in the firewall and press Start again.

**Expected**

- [ ] `blueprint://` is registered under `HKCU\Software\Classes\blueprint` (no admin rights asked).
- [ ] The launcher window and the picker show the app icon and the profile names only (no email addresses).
- [ ] The newly created browser profile appears in the picker without a reinstall.
- [ ] A confirm window opens before each start; the chat opens with the prompt filled in and is not sent.
- [ ] `startmany` shows one picker for the cells and opens one confirm window per chosen profile; more than 12 cells or a duplicate id is refused.
- [ ] `%LOCALAPPDATA%\BlueprintLauncher\cells.json` has a record per started cell and the record of a merged cell is removed on `sync`.
- [ ] With the launcher blocked in the firewall everything still works (it opens no network connection).

## 12a. Windows auto-send checklist

On the Windows PC from step 12, for each browser you test (Chrome and Edge at least; others only if the launcher lists them). What is untested is listed in `docs/panel-integration.md`.

1. Run `blueprint-launcher.exe --check-autosend` (add the browser and the profile folder if you want a specific one). It is read-only and sends nothing.
2. Start a real cell with Auto-send ticked in each state below, one row at a time. Use a ready cell of the test repo each time.

| State | What to do | Expected |
| --- | --- | --- |
| Check report | `blueprint-launcher.exe --check-autosend` | A message box with a report, and a new entry in `autosend.log`. Nothing is sent. |
| Window in front | Tick Auto-send and the allow box, click Open, leave the new window in front. | A small status window, a 3 second countdown, the prompt is sent once, the window returns to its normal size. |
| Another window in front | Click Open, then keep working in another window. | The same result. Focus stays in your other window and your typing is not interrupted. It can take longer. |
| Window started maximized | Make the browser open its windows maximized, then click Open. | The new window is parked small, the prompt is sent, the window comes back. If it fails, the status says **Not sent, press Send yourself** and the prompt is pre-filled. Write down which. |
| Two cells in start-many | Start two ready cells together with start-many. | One cell at a time, each in its own new window, each sent once. The second starts after the first has finished. |
| Repo not yet allowed | Tick Auto-send but not the allow box (repo not in `allowedRepos`), click Open. | Nothing is sent. The chat opens with the prompt pre-filled and you press Send yourself. |
| Cancel during the countdown | Click Open, press Cancel while the 3 seconds run. | Nothing is sent. **Not sent, press Send yourself**, the prompt stays pre-filled, no second attempt. |
| Prompt edited by hand | Click Open, then add a word to the prompt in the chat before the countdown ends. | Nothing is sent. **Not sent, press Send yourself**. Your edited text is left as you typed it. |

**Expected**

- [ ] Every row above gives the result in its Expected column, for each browser tested.
- [ ] No cell was sent twice and no prompt other than a cell prompt was sent.
- [ ] `%LOCALAPPDATA%\BlueprintLauncher\autosend.log` has one entry per attempt and no prompt text, URL or repo name.
- [ ] `autosend-sends.json` has one time per real send.
- [ ] Unticking Auto-send (or `autoSend` false in `settings.json`) gives a chat that is only pre-filled.

## 12b. Reservation checklist

On the panel and the Windows launcher, with a ready cell of the test repo.

| Check | What to do | Expected |
| --- | --- | --- |
| Cancel in the dialog | Click Start, then Cancel in the launcher window. | Nothing stays reserved: the card is ready again and the header chip does not say Reserved by you. |
| Cancel reservation without the admin key | Reserve a cell, then use Cancel reservation in the panel. | It works with only the panel login. No admin key is asked. The answer is `UNRESERVED <cell>`. |
| Expiry | Reserve a cell and do nothing for 3 minutes. | After 3 minutes the reservation is gone and the card is ready for anyone. The launcher text says '3 minutes'. |
| Reserve after confirm | Click Start, confirm in the launcher, wait before sending. | The cell stays reserved for you (180 s) until the chat claims it. |

**Expected**

- [ ] Every row above gives the result in its Expected column.
- [ ] No git commit was written by any reservation or cancel.

## 12c. Steward auto-send checklist

On the Windows PC from step 12, with auto-send ticked.

| Check | What to do | Expected |
| --- | --- | --- |
| Allowed repo | Tick Auto-send and the allow box for the repo, start the Steward. | A small status window, a 3 second countdown, the Steward prompt is sent. |
| Countdown | Watch the countdown. | It counts 3, 2, 1 and shows a Cancel button. |
| Cancel | Press Cancel during the countdown. | Nothing is sent. **Not sent, press Send yourself**, the prompt stays pre-filled. |
| One press | Let it run to the end. | The prompt is sent exactly once. No second send. |
| Repo not allowed | Start the Steward for a repo that is not allowed on this PC. | Nothing is sent. The prompt is pre-filled and you press Send yourself. |

**Expected**

- [ ] Every row above gives the result in its Expected column.
- [ ] `autosend-sends.json` has one time per real send.

## 12d. Edited prompt checklist

| Check | What to do | Expected |
| --- | --- | --- |
| Edit | In the launcher window change a word in the prompt box and open the chat. | The chat is pre-filled with your edited text. The link carried no prompt text. |
| Auto-send of the edit | Do the same with Auto-send and the allow box ticked. | After the countdown your edited prompt is sent once. |
| Reset | Press Reset. | The prompt box shows the default template again. |
| Saved default | Close and reopen the launcher window. | The default template is shown, not your last edit, unless you saved a new default. |

**Expected**

- [ ] Every row above gives the result in its Expected column.

## 12e. Profile list checklist

| Check | What to do | Expected |
| --- | --- | --- |
| Untick | Click Edit list, untick a profile, save. | The profile is no longer listed in the launcher window. |
| New tag | Install or create a profile after the list was saved. | It is shown with the tag **New** until you save the list once. |
| Not found | Remove a profile folder (or use a profile that was deleted). | It is shown as **Not found** and cannot be started. |
| Last choice | Start a cell with one profile, then open the launcher window again. | That browser and profile is preselected. |
| Start menu shortcut | Open 'Blueprint launcher - browsers and profiles' from the Start menu. | The list editor opens (`--profiles`) and nothing is started. |
| New browsers | If installed: Vivaldi, Chrome Beta, Canary, Edge Beta, Edge Dev, Chromium. | Each is listed with its profiles and opens the chat in the chosen profile. |

**Expected**

- [ ] Every row above gives the result in its Expected column.

## 12f. Freshness and sidebar checklist

On the panel, run once with the hub on and once with the hub off (no webhook).

| Check | What to do | Expected |
| --- | --- | --- |
| Covered window | Keep the panel open and visible and change a cell (for example release it). | The chip says **Live** and the change shows. |
| Hidden tab | Switch to another tab for a minute, then return. | The panel refreshes at once on return and the chip says **Live**. |
| Change with the hub | With the hub and the webhook on, push a commit to the test repo. | The change shows in about 3 seconds. |
| Change with the hub off | Turn the hub off, push a commit. | The change shows within the 5 s safety poll plus a short delay. |
| Slow and Not updating | Block the network for the panel for a while. | The chip goes to **Slow**, then **Not updating**, the last state stays visible marked stale, and it returns to Live when the network is back. |
| Sidebar row at 0 | Merge or finish the only cell of one status (for example the last Ready cell). | That status row disappears from the sidebar, filtered or not. |

**Expected**

- [ ] Every row above gives the result in its Expected column.
- [ ] The webhook delivery shows a green tick on GitHub (Settings, Webhooks, Recent Deliveries).

## 12g. Token reuse checklist

In real chats on the test repo.

| Check | What to do | Expected |
| --- | --- | --- |
| Outline | Have a chat call `read_files` on a file with more than 400 lines. | The reply is an outline (headings and line ranges), not the whole file. |
| READ BEFORE line | Have the same chat read a file it already read. | The reply carries a **READ BEFORE** line. |
| know: after a release | Have a chat add a `know:` note, release the cell, start the next chat on it. | The next chat sees the `know:` note in its briefing and does not re-read what it covers. |
| Hotspot in the Steward briefing | Start the Steward after a few cells ran. | The briefing lists the token hotspots (files read most often). |

**Expected**

- [ ] Every row above gives the result in its Expected column.

## 13. Clean up

- [ ] After each run, read the panel text of every cell that is not merged and write it in the results sheet.
- [ ] Close all test chats.
- [ ] Delete the GitHub test repo (Settings, Danger Zone).
- [ ] Delete the Worker: `npx wrangler delete` (or roll back, see `docs/deploy.md`). Remove the secrets you only created for this test: `npx wrangler secret delete PANEL_TOKEN` and the others.
- [ ] Revoke or rotate the `GITHUB_TOKEN` if it was made only for this test.
- [ ] Uninstall the launcher: `.\launcher\install.ps1 -Uninstall` (or remove `HKCU:\Software\Classes\blueprint`), then delete `%LOCALAPPDATA%\BlueprintLauncher`.
- [ ] Clear the `ADMIN_KEY`, `PANEL_PASSWORD` variables from your shell (`unset ADMIN_KEY PANEL_PASSWORD`).
- [ ] Delete the renamed sample files (`out/`).

## Results sheet

Copy this, fill it in, and keep it with the release notes.

| Step | Result (OK / FAIL) | Note |
| --- | --- | --- |
| 2 Test repo | | |
| 3 Deploy | | |
| 4 init_blueprint | | |
| 5 Publish plan | | |
| 6 Panel | | |
| 6a Panel header | | |
| 7 Smoke script | | |
| 8 Three chats | | |
| 9 Heal | | |
| 10 Resume | | |
| 11 Steward | | |
| 12 Launcher | | |
| 12a Auto-send checklist | | |
| 12b Reservation | | |
| 12c Steward auto-send | | |
| 12d Edited prompt | | |
| 12e Profile list | | |
| 12f Freshness and sidebar | | |
| 12g Token reuse | | |
| 13 Clean up | | |

## Run 2 results

Run of 2026-11-10 on abbashaji/e2e. The plan is in `docs/e2e/run2-plan.md`.

| Check | Result | Finding and fix |
| --- | --- | --- |
| Happy path | passed | |
| Run ready with several cells, no false CONFLICT | passed | |
| Replaced cell hidden | passed | |
| Dependent cell on a replaced cell (gate fix) | passed | |
| Steward: one start, one release, no admin key | passed | |
| Path gap | needed the Steward | F2, fixed by C-081 |
| Spec gap | not picked up, shown as Running | F1, fixed by C-082, C-086 and C-087 |
| Fresh repos | got the old gate from the embedded kit | F3, fixed by PR 78; existing repos need `init_blueprint` with `upgrade:true` |

Not covered by this run: release and cancel reservation, sync links, auto-send, Steward button states. They need the panel and `scripts/e2e-smoke.mjs`.
