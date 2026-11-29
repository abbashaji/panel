# Blueprint Panel: integration status

This file lists what the automated tests cover and, separately, what has **not** been verified. Nothing in the NOT VERIFIED list has been run against a real service or machine.

## Covered by automated tests

- `test/panel_integration.test.ts` (Worker, against `test/fakegh.ts`, not real GitHub): login, state, reserve, a pinned `next_cell` claims exactly the reserved cell, a plain `next_cell` skips a reserved cell, release needs the admin key.
- `web/src/integration.test.tsx` (jsdom, mock data): `App` renders every slot: graph, inspector, shell, table, launch.
- `launcher/Core.Tests`: launcher parsing, validation and local record logic.

## NOT VERIFIED

- [ ] **`/panel/*` routing next to `OAuthProvider`.** Routing in `src/index.ts` is only exercised in tests, not on a deployed Worker with the real OAuth provider in front.
- [ ] **GraphQL fields for merged PRs and the merge sha.** `sha.merged` may be `null`; the extended query in `github.ts` has not been checked against the live GitHub schema.
- [ ] **`github.ts` has never run against real GitHub.** All tests use `test/fakegh.ts`. Rate limits, pagination, permissions and response shapes are unchecked.
- [ ] **`blueprint://` permission prompt on real Windows + Chrome/Edge.** The browser's "open external app" prompt, and whether `--profile-directory=<folder>` selects the right profile, are untested on a real machine.
- [ ] **`claude.ai/new?q=` prefill on the user's account.** Whether the prompt is pre-filled for a given account, plan or browser profile is unconfirmed.
- [ ] **Long-poll limits.** `wait_seconds` behavior under real Worker time limits is untested.
- [ ] **The reservation race.** KV is eventually consistent, so two callers can both see a cell as unreserved. The git branch lock (the `claim(<id>):` commit) is the arbiter; the reservation is only a courtesy. This race has not been exercised for real.
- [ ] **The Durable Object hub and its migration on Cloudflare.** `wrangler deploy` applying the migration, and the hub pushing a change to an open panel, have not run on a deployed Worker.
- [ ] **The webhook signature with a real GitHub delivery.** `GITHUB_WEBHOOK_SECRET` and the signature check were tested only with made-up payloads.
- [ ] **Steward auto-send on Windows.** Opt-in, per-repo allowance, countdown and one press for the Steward chat.
- [ ] **Edited prompt auto-send.** Sending a prompt changed in the launcher window.
- [ ] **The new browsers.** Vivaldi, Chrome Beta, Canary, Edge Beta, Edge Dev and Chromium: detection, profiles and launch.
- [ ] **The ManageProfilesForm and the Start menu shortcut.** 'Blueprint launcher - browsers and profiles' (`--profiles`).
- [ ] **The outline and `know:` flow with a real chat.** `read_files` outline on a 400+ line file, the READ BEFORE line, the `know:` note after a release and the token hotspot in the Steward briefing.
- [ ] **Pinned call without `who`.** The launcher prompt carries no `who`, so a pinned call can claim a cell reserved for someone else (contracts, open point (a)).

Built-in auto-send (launcher): measured only on Chrome 158.0.8127.38, Windows 10 build 19045, one machine and one profile, on 2026-11-26. The results are in `docs/autosend-native.md`. Not tested:

- [ ] **Browsers.** Edge, Firefox, Opera, Yandex and Brave.
- [ ] **Windows 11.**
- [ ] **A second virtual desktop.**
- [ ] **claude.ai project pages.**
- [ ] **Non-English claude.ai.** The Send button is found by name.
- [ ] **High-DPI scaling.**
- [ ] **An elevated (administrator) browser.**
- [ ] **Several cells started one after another.**
- [ ] **A browser that is already running with another profile.**
- [ ] **Chrome starting the new window maximized.**
