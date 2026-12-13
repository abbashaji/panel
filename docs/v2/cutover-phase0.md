# Phase 0 cutover: Python gate to TypeScript gate

## Amendments (read first; they override the rest of this document)
Found while rehearsing this cutover on a clean clone on 2026-12-11.

1. **Do not protect the engine through `protected_paths`.** Merged cells C-123 to C-128 list `engine/*.ts` in their allowed paths, and cells are immutable, so protecting those paths makes the plan invalid (9 errors) and every later cell would fail the gate. Instead the gate code is **pinned by the git tag `gate`**: every workflow checks the engine out from `refs/tags/gate` and takes the plan and config from the default branch. Engine, `src/plan.ts`, `package.json` and `package-lock.json` can change on `main` through cells, but a change affects the gate only when the owner moves the tag. `blueprint.yaml` stays unchanged.
2. **Promoting gate changes.** Review `git diff gate..main -- engine src/plan.ts package.json package-lock.json`, then `git tag -f gate <sha> && git push -f origin gate`. This is the owner's approval of changes to the safety net.
3. **Push order matters.** Create and push the tag first, then `main`; the new `validate-plan` workflow runs on the push and needs the tag.
4. **Keep the golden parity tests.** `test/parity.test.ts`, `test/panel_parity.test.ts` and `test/fixtures.json.gz` do not run Python; after cutover they are the only record of how the Python gate behaved. Delete only the tests that execute Python: `test/engine_parity_lib.ts`, `test/engine_parity_static.test.ts`, `test/engine_parity_accept.test.ts`, and the fixture generator `test/gen_fixtures.py`.
5. **The kit shipped to other repos is unchanged.** `src/kit.ts` still embeds the Python gate and workflows, and `scripts/embed_kit.py` reads an external `blueprint-kit` folder, not this repository's `tools/`. Do not run `init_blueprint` on this repository after the cutover: its update mode would restore the Python workflows. Migrating the kit to the engine is a later wave.
6. `src/common.ts` told users to run `tools/validate_graph.py`; it now says `node engine/validate_graph.ts`.

Owner only. It edits protected files (`.github/**`, `tools/**`), so no cell can do it. It is one commit on `main`.

## Preconditions

- C-123 to C-129 are merged.
- `main` is green, including the parity tests: `npm ci && npm run typecheck && npm test`.
- `npm ci` succeeds on `main` as is. After the cutover the gate has no `npm install` fallback, so an out-of-sync `package-lock.json` fails every gate run.
- No cell is running or waiting for CI, and no `cell/*` PR is open.

## Files to copy

| From | To |
|---|---|
| `engine/templates/cell-checks.yml` | `.github/workflows/cell-checks.yml` |
| `engine/templates/cell-gate.yml` | `.github/workflows/cell-gate.yml` |
| `engine/templates/cell-preflight.yml` | `.github/workflows/cell-preflight.yml` |
| `engine/templates/validate-plan.yml` | `.github/workflows/validate-plan.yml` |

`.github/blueprint-setup.sh` does not change.

## Files to delete

- `tools/blueprintlib.py`
- `tools/cell_gate.py`
- `tools/next_cell.py`
- `tools/validate_graph.py`
- `test/parity.test.ts`
- `test/panel_parity.test.ts`
- `test/gen_fixtures.py`
- `test/fixtures.json.gz`, only if nothing else uses it

Before deleting, search for other users:

```sh
git grep -nE 'tools/|blueprintlib|cell_gate|next_cell\.py|validate_graph\.py|fixtures\.json' -- test engine src scripts .github package.json
```

- A test that **runs** a Python tool (for example an engine parity test) would fail after the deletion. Delete it in the same commit.
- A test that reads `fixtures.json.gz` keeps the fixtures alive.
- Comments that only mention the tools can stay.

`test/panel_parity.test.ts` does not run Python: it compares `src/panel/state.ts` with `src/plan.ts` using the committed fixtures. Deleting it also removes that check. To keep the check, keep this file and the fixtures.

## The commit

```sh
git checkout main && git pull
for f in cell-checks cell-gate cell-preflight validate-plan; do
  cp engine/templates/$f.yml .github/workflows/$f.yml
done
git rm tools/blueprintlib.py tools/cell_gate.py tools/next_cell.py tools/validate_graph.py \
  test/parity.test.ts test/panel_parity.test.ts test/gen_fixtures.py
git rm test/fixtures.json.gz   # only if the search above shows no other user
npm ci && npm run typecheck && npm test
git add .github/workflows
git commit -m 'phase 0 cutover: TypeScript gate'
git push
```

## Protect the new gate code (owner decision)

`tools/**` is always protected. `engine/**`, `src/plan.ts`, `package.json` and `package-lock.json` are not, and after the cutover they are what the gate runs from `main`. A cell whose `allowed_paths` include them can change the gate for every later cell.

- Option A: add them to `protected_paths` in `blueprint.yaml`. Safest, but later cells cannot edit the engine.
- Option B: leave them open and check `allowed_paths` for these files before you publish a wave.

## What differs after the cutover

- The workflows run `node engine/...` on Node 22. The trusted checkout gets `npm ci --omit=dev --ignore-scripts`.
- `actions/setup-python` and `pip install pyyaml` are gone. Acceptance commands that call Python get the runner's preinstalled Python, with no version pin and no PyYAML installed by the workflow.
- The default project setup (used only without `.github/blueprint-setup.sh`) also relies on that preinstalled Python. This repository has the script.
- The `verdict` job checks out into `trusted/` instead of the workspace root.

## What breaks without `next_cell.py`

You can no longer claim a cell from a terminal (`python tools/next_cell.py`) in this repository. This is accepted: chats claim through the connector's `next_cell`, which `BLUEPRINT.md` requires, and design brief 4.10 says the script is not ported.

## Not covered: other repositories

`src/kit.ts` (what `init_blueprint` installs into other repositories) still embeds the Python tools. A later wave handles it. Until then, do not run `init_blueprint` with `upgrade: true` on this repository: it would bring back the Python workflows and tools.

## Verification

1. The `validate-plan` run for the cutover commit is green and its log shows `node engine/validate_graph.ts --waves`.
2. Publish a trivial cell (one new small file, acceptance `test -s <file>`) and let a chat claim it.
3. Run a preflight before the file exists: it must report FAIL.
4. Let the chat write the file and run a preflight again: it must report PASS. The run log shows `node trusted/engine/gate.ts`.
5. Publish and run a real small cell through the new gate. Its PR must pass, merge by itself, and trigger `validate-plan`.

Any gate error, or a FAIL you cannot explain, means roll back.

## Rollback

Revert the cutover commit. It is an owner commit, so it does not depend on the gate working.

```sh
git revert <cutover-sha>
git push
```

This restores the old workflows, the tools and the deleted tests. If a clean revert is no longer possible, take the gate from tag `v1.0.0` and commit it:

```sh
git checkout v1.0.0 -- .github/workflows tools
git commit -m 'roll back to the Python gate'
git push
```

That overwrites later workflow changes, and the old Python rules do not include rules added to `src/plan.ts` since that tag.
