# Source map: files a New project build would touch

Written in cell C-316 at base f44b77f. Read-only research: nothing is decided here and no source file was changed. Line numbers are from the files as read at that base. **UNVERIFIED** = not confirmed in source.

How it was found: `package.json` has no `main` field, so the entry came from `wrangler.toml:2`; `src/kit.ts` has no import statements (none in lines 1-26, none in its outline), so the link to it was found the other way round, from the file that imports it (`src/engine.ts:10`).

## Map

| Role | Path | Lines | Fact |
|---|---|---|---|
| Worker entry (config) | wrangler.toml | 2 | `main = "src/index.ts"`. `package.json:8-9` only wraps `wrangler dev` and `wrangler deploy`. |
| Worker entry (code) | src/index.ts | 31-38 | The default `fetch` asks `handlePanelRequest` first (34-35); anything it returns null for goes to the OAuth provider and the MCP endpoint `/mcp` (21-29, 36). |
| Worker bindings and allow-list | wrangler.toml | 7-9, 19, 25-28, 33-39 | KV `OAUTH_KV`; `ALLOWED_REPOS = "abbashaji/*"` (19); the panel SPA is served from `./web/dist` with `run_worker_first = true` (25-28); Durable Object `PanelHub` (33-39). Secrets (GITHUB_TOKEN, MCP_AUTH_TOKEN, ADMIN_TOKEN, PANEL_TOKEN) are named only in comments. |
| Worker env type | src/tools.ts | 27-38 | `Env` lists the secrets and vars the code reads. |
| Panel router | src/panel/router.ts | 23-70 | `handlePanelRequest`: webhook 28; SPA via `serveAsset` (11-21) at 29; login 37; cookie auth 39-40; `/panel/api/version` 42-48; `/panel/api/state` 50-63; owner routes 65-66; actions 68-69. |
| Panel page (HTML shell) | web/index.html | 1-18 | Loads `/src/main.tsx` (16). |
| Panel page (mount) | web/src/main.tsx | 1-15 | Renders `App` inside a React Query provider. |
| Panel page (app) | web/src/App.tsx | 17-20, 104-105, 124-140 | Feature slots are found with `import.meta.glob` over graph, inspector, shell, table and launch (17-20). `Gate` shows `LoginScreen` or `Body` (124-129). `Body` mounts `InboxLauncher` and `ProposalsCard` at the top left of the main area (104-105). `App` is 130-140. |
| Panel page (repo entry) | web/src/core/LoginScreen.tsx | 1-76 | One form: an existing `owner/name` and the panel password. |
| Panel page (repo switch) | web/src/shell/RepoSwitcher.tsx | 42-49 | `go()` accepts only an `owner/name` string for a repository that already exists; the error text says so (47). |
| Panel page (owner dialog) | web/src/inbox/InboxLauncher.tsx | 9 | Tabs are Inbox, Status and Team. The admin key lives in component state. |
| Panel page (genesis Start) | web/src/inbox/InboxSection.tsx | 128-140 | A "Genesis due" section with a Start link (anchor at 136, href from `startPath` in `web/src/inbox/genesis_model.ts`, which was not read). |
| Panel page (owner POST client) | web/src/inbox/api.ts | 9-25 | `ownerPost(path, body)` posts JSON to `/panel/api<path>`. Its callers seen: `/approvals` and `/gate/promote` in InboxSection.tsx, `/invites` in TeamPage.tsx. |
| Panel page (start link) | web/src/inbox/TeamPage.tsx | 72 | Builds `<origin>/go/<repo>`. The handler of `/go/` was not found in the files read: **UNVERIFIED**. |
| Panel state API (route) | src/panel/router.ts | 50-63 | `GET /panel/api/state?repo=` resolves the repo, answers `buildPanelState`, maps GitHub rate limits to 503 and other errors to 502. |
| Panel state API (builder) | src/panel/state.ts | 25, 32, 281 | `PanelDeps` (25); cache TTL 60 s (32); `buildPanelState(env, repo, deps)` starts at 281 (the file has 494 lines; only its outline and 281-284 were read). |
| Panel state API (client) | web/src/core/api.ts | 156-170 | `getState(repo)` calls `/state?repo=` and falls back to mock data in dev. There is no function in this file that calls `init-blueprint`. |
| Panel state API (types) | web/src/core/types.ts, src/panel/types.ts | not read | Both exist (directory listings). The `PanelState` shape was not read. |
| Panel POST routes (cookie plus admin key) | src/panel/actions.ts | 22 | Owns reserve, unreserve, release, clear-feedback, steward-release, steward-code, proposals/publish. |
| Panel POST routes (owner) | src/panel/owner_routes.ts | 26 | Owns approvals, gate/promote, invites, publish-plan, takeover, init-blueprint. |
| init_blueprint (panel route) | src/panel/owner_routes.ts | 26, 90, 109-111, 173-176 | `POST /panel/api/init-blueprint` exists. It needs the admin key (109-111), calls `initBlueprint(api, repo, opts, a)` (90) with `{repo, upgrade}` (174), and counts `OK` or `ALREADY_INITIALIZED` as success (175). |
| init_blueprint (MCP tool) | src/tools.ts | 105, 369-372 | Handler `engine.initBlueprint` (105); tool registered with inputs `repo` and `upgrade` (369-372). |
| init_blueprint (logic) | src/engine.ts | 22-57 | Marker file name (23); files an upgrade never touches (24); `initBlueprint` is 28-57. An empty repo gets a `README.md` first (30-33). A fresh install writes every `KIT_FILES` entry (39-43); `upgrade:true` rewrites all but `blueprint.yaml`, `cells/_TEMPLATE.yaml` and `docs/decisions.md` (44-49); then the marker, one commit and a fast-forward of the main branch (50-53). |
| Kit file set | src/kit.ts | 1-3, 4, 6-7, 9-14, 521-540 | Header says the engine is checked out by tag and "no Python tool is part of the kit" (1-3). `KIT_VERSION = "c4a81d5e"` (4); engine repo and tag defaults (6-7); `KitParams` (9-14). `kitFiles()` (521-538) returns eight files: four workflows, `BLUEPRINT.md`, `blueprint.yaml`, `cells/_TEMPLATE.yaml`, `docs/decisions.md`. `KIT_FILES` is 540. |
| Kit templates | src/kit.ts | 27, 286, 326, 367, 403, 442, 469, 512 | Start lines of CELL_CHECKS, CELL_GATE, CELL_PREFLIGHT, VALIDATE_PLAN, BLUEPRINT_MD, BLUEPRINT_YAML, CELL_TEMPLATE, DECISIONS_MD. Template bodies were not read in this cell. |
| Kit link to the Worker | src/engine.ts | 10 | The only importer found: `import { KIT_FILES, KIT_VERSION } from "./kit.ts"`. Chain in source: `wrangler.toml:2` to `src/index.ts:6` (imports `tools.ts`) to `tools.ts:105` to `engine.ts:28`. Whether the deployed Worker was built from this commit: **UNVERIFIED**. |
| Kit version marker | src/engine.ts | 23, 50 | `initBlueprint` writes `.github/blueprint-kit.version` with the value of `KIT_VERSION`. `kitFiles()` does not include it. |
| next_work and genesis | src/tools.ts | 13, 73-83, 101-102, 316-319 | `next_work` has a handler (73-83) and is registered (316-319). `apply_changes` and `submit_cell` route genesis ids to `next_work_genesis.ts` (imported at 13, used at 101-102). That file was not read. |

## Differences from the proposal and decision sheet

These are facts from source, not decisions. They sit beside claims in `docs/v2/proposal-new-project.md` (P) and `docs/v2/decision-new-project.md` (D).

1. P F5 says no file records the installed kit version. Source: `engine.ts:23,50` writes `.github/blueprint-kit.version`. The name differs from the `.github/blueprint-kit.json` that P proposes.
2. P 2.1 step 3 describes a bootstrap of an empty repo as new work. Source: `initBlueprint` already creates `README.md` in an empty repo (`engine.ts:30-33`).
3. P F6 and its unverified point 2 ask whether `next_work` is served. Source has it (`tools.ts:73-83`, `316-319`); whether it is deployed is **UNVERIFIED**.
4. P F2 and D NP-6: in this source the `init_blueprint` path uses `src/kit.ts` end to end (chain in the "Kit link to the Worker" row). The comment at `engine.ts:26-27` still says "workflows, tools", which does not match the eight files `kitFiles()` returns. Which text is right for the deployed Worker is left to the owner.
5. P 2.1 step 1 asks for a new form. Source: an owner route `init-blueprint` with the admin key already exists (`owner_routes.ts:26,173-176`); see Q7 for the UI side.

## Q7

**Q7: Does a New project button or page already exist in the panel?**

**Answer: no.** No New project button, page, dialog or palette entry was found in any panel file read. What exists is on the server side only: the owner route `POST /panel/api/init-blueprint` (`src/panel/owner_routes.ts:26,90,173-176`) and the MCP tool `init_blueprint` (`src/tools.ts:105,369-372`). No panel client file read calls the route.

Evidence (each file read in full unless marked):

- `web/src/App.tsx:1-140`: the only two floating controls are `InboxLauncher` and `ProposalsCard` (104-105); an unselected repo shows `LoginScreen` (124-129).
- `web/src/core/LoginScreen.tsx:1-76`: asks for an existing repo and a password; no create or install action.
- `web/src/shell/RepoSwitcher.tsx:1-147`: opens an existing repo; `go()` at 42-49 rejects anything that is not `owner/name`.
- `web/src/shell/Header.tsx:1-210`, `Sidebar.tsx:1-98`, `Palette.tsx:1-158` (cell search only), `Settings.tsx:1-149` (display name, theme, launcher explanation): no New project entry.
- `web/src/inbox/InboxLauncher.tsx:1-58`: tabs are Inbox, Status, Team (line 9).
- `web/src/inbox/InboxSection.tsx:1-176`: approvals, gate promote, and the genesis Start link (128-140), which renders only when `inbox.genesis_due` is set (124, 128); how the Worker sets that field was not read (**UNVERIFIED**).
- `web/src/inbox/StatusSection.tsx:1-40`, `TeamPage.tsx:1-132` (invites and a start link), `web/src/inbox/api.ts:1-34`, `web/src/core/api.ts:1-292`: no `init-blueprint` call and no install function.
- `src/panel/router.ts:1-70`, `actions.ts:1-337`, `owner_routes.ts:1-187`: the server routes listed in the map; `init-blueprint` is the only install-related one.

**UNVERIFIED parts of this answer.** The search was by reading files; there was no text search over the repository. Files that could still hold a New project control and were **not read**: `web/src/launch/index.tsx` (501 lines, outline only), `web/src/shell/ProposalsCard.tsx`, `PublishProposalDialog.tsx`, `StewardChip.tsx`, `web/src/inbox/PlanItem.tsx`, `genesis_model.ts`, `plan_model.ts`, `ui.tsx`, `web/src/core/store.tsx`, and the folders `web/src/graph/`, `table/`, `inspector/`, `userscript/`, `e2e/`. Also not read: `src/auth.ts` (the `/go/` route and the OAuth page), `src/panel/auth.ts`, `webhook.ts`, `owner_view.ts`, `plan_view.ts`, `types.ts`, and `web/dist` (built output, not source). The built SPA in `web/dist` was not checked against the source.

## Files read for this map

`package.json`, `wrangler.toml`, `src/index.ts`, `src/kit.ts` (outline, 1-26, 519-540), `src/tools.ts` (1-113, 311-433, outline), `src/engine.ts` (1-300), `src/panel/router.ts`, `actions.ts`, `owner_routes.ts`, `state.ts` (outline), the `web/` files named in the Q7 evidence, and `docs/v2/proposal-new-project.md` and `docs/v2/decision-new-project.md`. Directory listings of `web/src/`, `web/src/shell/`, `core/`, `inbox/`, `launch/` and `src/panel/` were used to find file names.
