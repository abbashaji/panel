# Proposal: kit gate and New project

For the owner to choose from. Nothing here is decided and no code changes with it. Written in cell C-186 on 2026-12-17.

Read for this proposal: `docs/v2/design-brief.md`, `docs/v2/decisions.md`, and `src/kit.ts` (lines 1-150 and 286-540, base 4a2eb7c). The Worker, `engine/` and the auth code were not read, so every claim about them is marked.

Marks used: **[CHECKED]** confirmed in this cell, with the source named in section 6. **[UNVERIFIED]** not confirmed; check it before relying on it.

## 0. Summary

| Question | Recommended option | Main cost |
|---|---|---|
| 1a Gating plan and genesis | G1: one gate workflow for the prefixes `cell/`, `plan/`, `genesis/`; the engine picks the rules from the prefix | one edit to protected workflow files in every installed repo |
| 1b Updates | U2: a panel action that opens an update PR; kit files split into managed, seeded and owner-edited; a version marker file | a marker file, a "no open cell branch" precondition, one owner merge per update |
| 2 Idea paragraph | N1: the Worker commits the paragraph verbatim into `intents/I-001.md` in the install commit; the gate checks it stays unchanged | a validator rule and a size cap |
| 3 Permissions | P1: the owner creates the empty repo and adds it to the Worker's token; the token needs Contents, Pull requests, Actions and Workflows write | two manual GitHub steps per project |
| 3 Engine access | E1 if `abbashaji/panel` is private: publish the engine in a small public repo | a mirror step whenever the owner moves the tag |

## 1. The kit: from the Python gate to the TypeScript engine

### 1.1 Where the kit stands

Facts read from `src/kit.ts` at base 4a2eb7c:

- **F1.** The kit (KIT_VERSION `c4a81d5e`) installs four workflows (`cell-checks`, `cell-gate`, `cell-preflight`, `validate-plan`), `BLUEPRINT.md`, `blueprint.yaml`, `cells/_TEMPLATE.yaml` and `docs/decisions.md`. It installs no `tools/**`. The workflows check the engine out from tag `gate` of `abbashaji/panel` and run `node gate/engine/gate.ts` and `validate_graph.ts`. The tag and repo are kit parameters (`engineTag`, `engineRepo`).
- **F2.** This contradicts the OD-1 amendment in `decisions.md`, which says the kit installed by `init_blueprint` still ships the Python gate until a later wave. Either the amendment is stale or `kit.ts` is ahead of what the Worker deploys. This proposal assumes `kit.ts` is current. **[UNVERIFIED]** whether the deployed Worker's `init_blueprint` uses this file, and which repositories already hold a Python kit.
- **F3.** The gate triggers only for head branches starting `cell/`, and the PR title must start `cell(C-NNN):`. The gate runs three checkouts (trusted default branch, pinned engine tag, untrusted work branch); acceptance commands run in separate read-only jobs; a verdict job merges.
- **F4.** The accept jobs run only when the static check reports `runnable == 'true'`. A PR with no acceptance commands (a genesis or plan PR) has an empty matrix. **[UNVERIFIED]** that the verdict job, which was not read, merges on an empty matrix.
- **F5.** No file in the kit records which kit version is installed. `KIT_VERSION` is not written into the repository. `blueprint.yaml` already says an update never overwrites the project's own `context:` setting, so an update path is assumed but its mechanism is not in `kit.ts`.
- **F6.** The kit's `BLUEPRINT.md` already tells chats to call `next_work` and expect a PROJECT block, which the brief schedules for phase 2. **[UNVERIFIED]** that the Worker serves `next_work` today. If it does not, a repo installed now instructs chats to call a missing tool (the text keeps `next_cell` as an alias).

### 1.2 Gating plan and genesis

What has to change in an installed repo for the new kinds (brief 4.4, OD-4: branches `plan/W-NNN` and `genesis/I-NNN`, merge subjects `plan(W-NNN):` and `genesis(I-NNN):`):

- the `if:` of `cell-gate.yml`, which today accepts only `cell/`;
- the title rule documented on the `title` input of `cell-checks.yml`;
- `blueprint.yaml`: `artifact_kinds`, `approvers`, `context` (none are in the kit's file today);
- `validate-plan.yml` stays as is: it validates `cells/`, and a plan in `plans/` is inert data checked by the gate instead.

| Option | What it is | Cost | Verdict |
|---|---|---|---|
| G1 | One gate. `cell-gate.yml` accepts `cell/`, `plan/`, `genesis/`; `--branch` and `--title` already reach the engine, which picks the validators from the prefix | one protected-file edit per repo; the engine must dispatch by prefix **[UNVERIFIED]**: `gate.ts` was not read | recommended |
| G2 | One workflow per kind (`plan-gate.yml`, `genesis-gate.yml`) calling `cell-checks.yml` | two more protected files per repo to install and update; trigger conditions in three places | not recommended |
| G3 | Gate only `cell/`; plan and genesis rely on the owner's approval | approval pins a blob but checks nothing: a plan could touch protected paths or assume an unaccepted proposal; brief principle 6 (verified is not authorized) is lost | not recommended |

Genesis specifics under G1:

1. **The install must be a direct commit to the default branch, not a PR.** `pull_request_target` takes its workflow from the base branch, so the workflows have to be on `main` before the first genesis PR can be gated.
2. **Allowed paths are computed.** The genesis item may write `intents/I-001.md` and the files in `blueprint.yaml` `context:`. The installer therefore writes a default `context:` list (brief 4.9: charter, architecture, glossary) into `blueprint.yaml`, which is protected from chats.
3. **No acceptance commands.** The gate is static validators only (intent and context validators, plus the verbatim check of section 2). See F4.
4. **Plan PRs** may write only `plans/W-NNN.yaml`. Approving a plan is not a PR: the Worker commits the cells and the approval record in one commit, as `publish_plan` does today (brief 4.5). That needs a token that can push to `main` directly, as for cells today **[UNVERIFIED]** (brief section 12 lists it as unchecked).
5. **First push to `main`.** `validate-plan.yml` runs on every push to `main`, including the install commit, on a repo with zero cells. **[UNVERIFIED]** that `validate_graph.ts --waves` accepts an empty `cells/`.

### 1.3 Updates and protected files

Cells may never touch `.github/**`, `BLUEPRINT.md`, `blueprint.yaml`, `tools/**`, `acceptance/**`, `cells/**` or `docs/decisions.md`, so every kit update to an installed repo is an owner-level commit. The engine itself is not part of that problem: OD-8 pins it by tag, so engine changes reach every installed repo when the owner moves `gate`, with no commit in those repos.

Split the kit files into three classes, so an update knows what it may overwrite:

| Class | Files | Update rule |
|---|---|---|
| Managed | the four workflows, `BLUEPRINT.md`, `cells/_TEMPLATE.yaml`, a new marker file `.github/blueprint-kit.json` (kit version, engine repo, engine tag) | overwritten, unless the installed file differs from what the recorded version would have written; then skipped and listed in the PR |
| Seeded | `blueprint.yaml`, `docs/decisions.md` | written once at install, never touched by an update; new keys are listed in the PR text for the owner to add |
| Owner-made | `cells/C-*.yaml`, `acceptance/**`, `intents/`, `plans/`, `approvals/` | never touched |

The marker lives under `.github/` so it is protected without a new rule.

| Option | What it is | Cost | Verdict |
|---|---|---|---|
| U1 | Manual: the panel shows the files, the owner commits them | does not scale past a few repos; easy to leave half-updated | fallback only |
| U2 | Panel action "Update kit": the Worker builds the file set, compares managed files with the recorded version, opens a PR from branch `kit/<version>` (not `cell/`, so the gate ignores it); the owner merges it on GitHub | the token needs the Workflows permission (section 3); the marker file; one owner merge per repo and update | recommended |
| U3 | Thin stubs: the installed workflows become short callers of reusable workflows in the engine repo at a pinned ref, so workflow logic moves with the tag | reusable workflows from a **public** repo are usable by any repo; from a **private** repo the engine repo's Actions "Access" setting must allow the caller **[CHECKED]**. A bad tag move reaches every repo at once (true today for the engine). Changing the pinned ref in a stub is still a protected-file commit. Whether the `pull_request_target` safety argument in the `cell-gate.yml` header still holds with a cross-repo called workflow is **[UNVERIFIED]** | later improvement; U2 delivers the one-time switch to stubs |

Precondition for any update PR: no open `cell/`, `plan/` or `genesis/` branch or PR. Workflows come from the base branch, so a merged update changes the gate under any PR still open; parity tests cover 36 scenarios, not every case.

**Moving repos that still hold the Python kit.** The update PR replaces the workflows, deletes the Python files in `tools/` (the brief names `blueprintlib.py`, `cell_gate.py`, `next_cell.py`, `validate_graph.py`; the list in a given repo is **[UNVERIFIED]**), adds the marker, and leaves `cells/`, `acceptance/`, `blueprint.yaml` and `docs/decisions.md`. Brief section 1 says compatibility with existing projects is not a constraint, so the owner may instead reinstall; ask how many repos exist before building U2's migration path.
