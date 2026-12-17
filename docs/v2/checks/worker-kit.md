# What the Worker installs and serves

Written in cell C-318 at base 12f5189. Read-only research: nothing is decided here and no source file was changed. **UNVERIFIED** = source read in this cell cannot show it. Only files named by `docs/v2/checks/source-map.md` were read, so `src/github.ts`, `src/next_work.ts` and `src/protocol.ts` (imported by `src/tools.ts`) were not.

## 1. NP-6: what init_blueprint installs

**Yes, it installs the file set of `src/kit.ts`. That set contains neither the Python gate nor a copy of the TypeScript engine; its workflows check the TypeScript engine out at run time.**

- Chain: MCP tool (`src/tools.ts:369-372`) to handler (`src/tools.ts:105`) to `initBlueprint` (`src/engine.ts:28-57`), which takes `KIT_FILES` from `./kit.ts` (`src/engine.ts:10`). The panel route calls the same function (`src/panel/owner_routes.ts:90,173-175`).
- The set is `kitFiles()` (`src/kit.ts:521-540`): four workflows (`cell-checks`, `cell-gate`, `cell-preflight`, `validate-plan`), `BLUEPRINT.md`, `blueprint.yaml`, `cells/_TEMPLATE.yaml`, `docs/decisions.md`. A fresh install writes all eight (`src/engine.ts:39-43`) plus `.github/blueprint-kit.version` (`src/engine.ts:23,50`).
- `upgrade:true` skips `blueprint.yaml`, `cells/_TEMPLATE.yaml` and `docs/decisions.md` (`src/engine.ts:24,44-49`). It only writes files; it removes none, so Python files of an older install would stay (`src/engine.ts:48-51`).
- Engine: the workflows check out `abbashaji/panel` at tag `gate` and run `node gate/engine/gate.ts` and `validate_graph.ts` (`src/kit.ts:1-3,6-7,27-285,367-401`). The only Python in the kit is the default setup of the project under test (pytest and requirements) when `.github/blueprint-setup.sh` is absent (`src/kit.ts:167-184`).
- The comment "workflows, tools" (`src/engine.ts:26-27`) does not match the eight files.
- Whether the deployed Worker was built from this source, and which repositories still hold a Python kit: **UNVERIFIED**.

## 2. F6: next_work and the PROJECT block

**The source serves both. That the deployed Worker does so today is UNVERIFIED, and one observation points the other way.**

- `next_work` is registered (`src/tools.ts:316-319`) and has a handler (`src/tools.ts:73-83`). `src/index.ts:6,21-26` serves those tools at `/mcp`. `next_cell` is described as its alias (`src/tools.ts:321-324`).
- `next_cell` replies pass through `afterClaim`, and the comment says claim and resume replies carry the PROJECT block (`src/tools.ts:84,91`). The block is built in `src/next_work.ts`, not read: its content and conditions are **UNVERIFIED**.
- The installed `blueprint.yaml` has `context:` commented out (`src/kit.ts:442-468`); what the PROJECT block holds for such a repo is **UNVERIFIED**.
- Observation, not source: in the chat that wrote this file, the connector's tool list had no `next_work`, the `next_cell` description did not match `src/tools.ts:321-324`, and its CLAIMED reply showed no PROJECT block. A stale tool list in the client or an older deployment would both explain the first two. Not resolved here.

## 3. NP-4: GitHub credential and permissions

**One static token in the Worker secret `GITHUB_TOKEN`. Its type (fine-grained or classic) and granted permissions are UNVERIFIED.**

- Declared as a string (`src/tools.ts:32`), named in a comment (`wrangler.toml:11`), passed to `createGitHubApi` (`src/tools.ts:7,45-56`; `src/panel/owner_routes.ts:119-123`). `Env` has no GitHub App id or private key field (`src/tools.ts:27-38`). How `src/github.ts` sends the token was not read.
- Which repositories the Worker accepts is a separate allow-list, `abbashaji/*` (`wrangler.toml:19`; `resolveRepo` in `src/engine.ts`). It does not show what the token can reach.
- Operations the code asks of the token: write a file, commit and move main (`src/engine.ts:32,51-52`); merge main into a branch and open a PR (`src/engine.ts:160-208`); dispatch a workflow, read runs and artifacts, rerun failed jobs (`src/engine.ts:211-320`).
- Inference, not from source: these need Contents, Pull requests and Actions write, and writing `.github/workflows/**` also needs Workflows (classic: `workflow` scope). The list covers only the lines read, not every module.
- Separate from this: the installed workflows use the Actions `github.token` with `contents`, `pull-requests` and `actions` write in the verdict job (`src/kit.ts:192-285`).

## 4. NP-5: engine repo and tag for installed kits

**Fields `engineRepo` and `engineTag` of `KitParams`, with defaults `KIT_ENGINE_REPO = "abbashaji/panel"` and `KIT_ENGINE_TAG = "gate"`.**

- Defaults `src/kit.ts:6-7`; fields `src/kit.ts:9-14`; applied and validated in `kitFiles()` (`src/kit.ts:521-527`); rendered into the workflow text (`src/kit.ts:19-25`).
- `init_blueprint` passes no parameters: it uses `KIT_FILES = kitFiles()` (`src/kit.ts:540`; `src/engine.ts:10,40`). The tool takes only `repo` and `upgrade` (`src/tools.ts:369-372`), and `Env` has no engine variable (`src/tools.ts:27-38`). So every install from this source gets the defaults; changing them needs a code change.
- `blueprint.yaml` has no engine field (`src/kit.ts:442-468`), and the version marker holds only `KIT_VERSION` (`src/engine.ts:50`). The installed values live in the workflow files.
- Whether `abbashaji/panel` is public and whether the tag `gate` exists: **UNVERIFIED**.
