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

Precondition for any update PR: no open `cell/`, `plan/` or `genesis/` branch or PR. Workflows come from the base branch, so a merged update changes the gate under any PR still open; the parity tests require at least 36 scenarios (OD-1), which is not every case.

**Moving repos that still hold the Python kit.** The update PR replaces the workflows, deletes the Python files in `tools/` (the brief names `blueprintlib.py`, `cell_gate.py`, `next_cell.py`, `validate_graph.py`; the list in a given repo is **[UNVERIFIED]**), adds the marker, and leaves `cells/`, `acceptance/`, `blueprint.yaml` and `docs/decisions.md`. Brief section 1 says compatibility with existing projects is not a constraint, so the owner may instead reinstall; ask how many repos exist before building U2's migration path.

## 2. New project and the idea paragraph

Today the idea lives in one chat. The goal is that the owner types it once, in the panel, and from then on it is git state that every later step reads from the repository.

### 2.1 Sequence (assumes the recommended options)

1. **Form.** Repo `owner/name`, the idea paragraph, an optional profile (brief 4.9: `founder` pre-fills the interview). The panel asks for the admin key again (OD-2 style), because the action commits workflow files, which carry code-execution authority like a plan.
2. **Checks by the Worker.** The repo is reachable with the token, is empty or holds only a README, and has no marker file. If the marker exists, refuse and offer "Update kit" (section 1.3).
3. **Bootstrap, only if the repo is empty.** One file (the marker) is created through the Contents API, which initializes the repository. **[CHECKED]** the Git Database API answers 409 on an empty repository and the Contents endpoint is the documented way to initialize it. This is a first commit, so no workflow runs yet.
4. **One install commit on `main`** through the Git Database API: the kit files, a `blueprint.yaml` with project name, `approvers: [<owner>]` and the default `context:` list, and `intents/I-001.md` (2.2).
5. **Read back** `main` and compare blob shas with what was sent. Any difference fails the action with the repo left in a state the same action can resume (the marker identifies it).
6. **Start card.** The panel shows a Start button for the genesis role. `next_work` finds genesis due: kit installed, no accepted intent, no cells (brief 4.4). The genesis item's instructions tell the chat to read the owner's words in `I-001` and run the interview.

"Typed once" means step 1 only. Everything after reads `intents/I-001.md` from git: the genesis chat, the PROJECT block of every later claim (brief 4.6), the plan item.

### 2.2 Options for where the paragraph lives

| Option | What it is | Cost | Verdict |
|---|---|---|---|
| N1 | The Worker writes the paragraph, unmodified, into `intents/I-001.md` under a heading `## Owner's words`. The genesis chat appends the interview below it. The gate fails any genesis PR in which that block differs from `main` | a validator rule in the engine; the approved blob contains words and interview together; changing the words later means a superseding `I-002` (brief 4.3) | recommended |
| N2 | Two files: `intents/I-001.idea.md` (raw, never edited) and `intents/I-001.md` written by the chat, which quotes it | the "never edited" rule is a path rule the gate does not have today; two files to read; the approved intent holds the words only if the chat quotes them correctly, which is the failure this proposal tries to remove | not recommended |
| N3 | The Worker keeps the paragraph in KV and returns it in the genesis claim | no engine change, but it is not git state (principle 1), disappears with the KV entry, cannot be reviewed on GitHub, and later plan chats never see it | not recommended |

With N1 the install commit carries the intent as **proposed**; nothing marks it so, because status is computed (approval record absent). The owner approves it after the interview (brief 4.9).

### 2.3 Details the owner may want to change

- **Size cap:** 4 KB for the paragraph (my assumption, not in the brief).
- **Title:** the first sentence cut at 80 characters; the genesis chat may retitle it.
- **The text is data.** The Worker never places it inside YAML front matter, only below the closing `---`, and claim responses present it as quoted data (brief section 6, prompt-injection row). Line endings are normalised to `\n` before writing; that is the only change.
- **Rerun and failure.** The marker makes the action idempotent. The install commit is atomic, so a failure leaves either nothing past the bootstrap commit or the whole kit.
- **Genesis done** is computed from a merge subject `genesis(I-001):` on `main`, not stored. The brief says genesis writes the intent; with N1 it appends to it, so brief 4.9 needs a one-line amendment.

## 3. Permissions for installing into an empty repository

### 3.1 What the install needs

| Need | Used for | Status |
|---|---|---|
| Contents: read and write | bootstrap commit, install commit, approvals, plan publish | **[CHECKED]** for the Contents and Git Database API behaviour; whether today's token already has it is **[UNVERIFIED]** |
| Workflows: write | creating or changing files under `.github/workflows/` | The automatic `GITHUB_TOKEN` cannot change workflow files; a PAT needs the Workflows permission (classic: `workflow` scope). **[CHECKED]** in three third-party documents, not on GitHub's own page |
| Pull requests: read and write | cell PRs, `kit/<version>` update PRs | already used for cells **[UNVERIFIED]** for the exact token |
| Actions: read and write | preflight dispatch, `validate-plan` dispatch (F-list: `cell-gate.yml` declares `actions: write`) | already used for cells **[UNVERIFIED]** for the exact token |
| Push to the default branch | install commit, approvals, plan publish | needs no branch protection that blocks the token. New repositories have none by default **[UNVERIFIED]** |
| Repository settings | Actions enabled; squash merge allowed (the verdict job squash-merges) | defaults **[UNVERIFIED]**; an owner or org policy can change them |
| Create a repository | only if the Worker creates the repo | see P2 |

Which credential the Worker uses today (fine-grained PAT, classic PAT or GitHub App) is **[UNVERIFIED]**: it is not named in the cell's reads.

### 3.2 Options for the credential and for creating the repo

| Option | What it is | Cost | Verdict |
|---|---|---|---|
| P1 | The owner creates the empty repo on GitHub and adds it to the Worker's token (repository list) | two manual GitHub steps per project; the Worker holds no repo-creation power; a fine-grained token lists its repositories explicitly **[UNVERIFIED]** | recommended |
| P2 | The Worker creates the repo | the token needs repo-creation rights, a much broader power. Whether a fine-grained PAT can create repositories at all is **[UNVERIFIED]**; a classic PAT with `repo` works but covers every repo of the account | not recommended |
| P3 | A GitHub App installed on selected repos (or all) with Contents, Pull requests, Actions and Workflows permissions | a new credential type: private key in a Worker secret, short-lived installation tokens, a change that touches every GitHub call. New repos are covered automatically only if the App covers all repos. Creating repos needs more permission still **[UNVERIFIED]** | revisit with per-teammate grants (OD-7) |

Whatever the choice, avoid "all repositories" write access on a personal token: one stolen or leaked key could then change every repo of the owner.

### 3.3 Engine access from the new repo

The kit's workflows check out the engine repo with `actions/checkout` and no token (F1). In a private repository the default token is scoped to that repository only, so a private engine repo cannot be read **[CHECKED]** (GitHub community discussion; Actions "Access" settings cover shared actions and reusable workflows, and whether they also cover a plain checkout is **[UNVERIFIED]**). It works if `abbashaji/panel` is public. Whether it is public is **[UNVERIFIED]**.

| Option | What it is | Cost | Verdict |
|---|---|---|---|
| E1 | Publish `engine/` and its lockfile as a small public repo; set kit parameter `engineRepo` to it | a mirror step when the owner moves the tag `gate`; engine code becomes public (the gate rules are not secret) | recommended, only if the panel repo is private |
| E2 | Make `abbashaji/panel` public | exposes everything in it | only if the owner wants that anyway |
| E3 | Give each installed repo a read token as a secret and pass it to the checkout | needs Secrets write permission; a secret sits in jobs that later run untrusted code, against the design in the `cell-checks.yml` header | not recommended |

### 3.4 Recommendation

P1 plus E1 (or nothing, if the panel is public). Move to P3 when invites and per-person scopes arrive in phase 1, because the credential question is reopened then anyway.

## 4. Decisions for the owner

- **NP-1** Gate shape: G1, G2 or G3.
- **NP-2** Update path: U1, U2 or U3, and whether repos that hold the Python kit are migrated or reinstalled.
- **NP-3** Idea storage: N1, N2 or N3, and the size cap.
- **NP-4** Credential and repo creation: P1, P2 or P3, and whether New project re-asks for the admin key.
- **NP-5** Engine access: E1, E2 or E3, after checking whether `abbashaji/panel` is public.
- **NP-6** Which text is right: the OD-1 amendment (kit still ships Python) or the header of `src/kit.ts` (it does not).

## 5. Unverified points

1. `init_blueprint` in the deployed Worker uses `src/kit.ts` as read (F2); which repos hold a Python kit.
2. The Worker serves `next_work` and the PROJECT block today (F6).
3. `engine/gate.ts` dispatches by branch prefix; the verdict job merges when the acceptance matrix is empty (F4).
4. `validate_graph.ts --waves` accepts a repo with no cells (1.2, point 5).
5. The Worker's credential type and exact permissions; that it may push to `main` and to `approvals/` as it does to `cells/` (brief section 12 lists the second).
6. New repositories have no branch protection and squash merge allowed.
7. Whether a fine-grained PAT can create repositories, and how its repository list is edited after creation.
8. Whether `abbashaji/panel` is public; whether Actions "Access" settings cover a plain `actions/checkout` of a private repo.
9. Whether the `pull_request_target` argument holds for U3 with a called workflow in another repo.
10. The Python file list in repos that still hold the old kit.
11. Every free-tier or plan limit for private repositories (Actions minutes); none was checked.

## 6. Sources checked in this cell

- GitHub Docs, "Using the REST API to interact with your Git database": 409 on an empty repository; the Contents endpoint initializes it.
- GitHub Docs, "Reusing workflow configurations" and "Share across private repositories": which repositories can call a reusable workflow, and the Access setting for private ones.
- GitHub community discussion 160497: the default token is scoped to the current repository; a private second repo needs its own token.
- Dynatrace GitHub connector documentation, the "GitHub PAT" wiki page (ernolf/ncmake) and a Databricks knowledge-base article: workflow files need the Workflows permission or `workflow` scope; `GITHUB_TOKEN` cannot change them.
