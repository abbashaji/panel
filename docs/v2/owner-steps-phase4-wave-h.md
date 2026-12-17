# Owner checklist: the New project choices

For the owner. This fills no `Owner choice:` line and recommends nothing new. The choices stay in `docs/v2/decision-new-project.md` ("D"); this file only says what is still open, what the checks changed, and what only GitHub or the deployed Worker can show.

Sources: D, `decision-new-project-findings.md` ("F", from C-312 and C-313), `checks/missing-cells.md` ("C-317"), `checks/worker-kit.md` ("C-318"), `checks/source-map.md` ("SM"). **UNVERIFIED** = no file read could show it.

**Admin key.** Never type it into a chat. Any step below that needs it is an action you do inside the panel (the owner dialog), where it stays in the page.

## Facts to look up once (used by several choices below)

Write each answer on the line under it.

**A. Is `abbashaji/panel` public?**
- Look: open `https://github.com/abbashaji/panel` while signed out (or in a private window). If it loads, it is public. Or: repo > Settings > General > scroll to Danger Zone > "Change repository visibility" shows the current state.
- Fill: `panel is: public / private`

**B. Does the tag `gate` exist on `abbashaji/panel`?**
- Look: repo main page > the branch dropdown > Tags tab, or `https://github.com/abbashaji/panel/tags`.
- Fill: `tag gate: exists at commit ___ / missing`

**C. Branch protection and required checks on the default branch.**
- Look: repo > Settings > Branches (rules under "Branch protection rules"), and repo > Settings > Rules > Rulesets (a ruleset can protect the branch without showing in Branches). Note the default branch name under Settings > General > Default branch.
- For each rule on that branch note: "Require a pull request before merging"; "Require status checks to pass" and the exact check names listed; "Restrict who can push to matching branches"; "Do not allow bypassing" (or who may bypass); "Require linear history".
- Fill: `default branch: ___ ; PR required: yes/no ; required checks: ___ ; push restricted: yes/no ; bypass allowed for: ___`
- Why it matters: `init_blueprint` writes one commit and moves the main branch itself (`src/engine.ts:50-53`). A rule that forbids direct pushes may stop that (UNVERIFIED, C-318 did not read branch protection).

**D. Squash-merge subject setting.**
- Look: repo > Settings > General > Pull Requests. Note whether "Allow squash merging" is ticked, and the "Default commit message" choice under it ("Default message", "Pull request title", "Pull request title and commit details", "Pull request title and description"). Also note which of merge commit and rebase are ticked.
- Fill: `squash allowed: yes/no ; default subject: ___ ; other merge types on: ___`

**E. Actions enabled.**
- Look: repo > Settings > Actions > General. Note "Actions permissions" (allow all, or restricted to listed actions), and under "Workflow permissions" whether the default is read-only or read and write, and whether "Allow GitHub Actions to create and approve pull requests" is ticked. Also open the repo's Actions tab: it should list the four kit workflows (`cell-checks`, `cell-gate`, `cell-preflight`, `validate-plan`) and show a past run.
- Fill: `Actions: enabled/disabled ; policy: ___ ; default token: read / read+write ; may create PRs: yes/no`
- Why: the installed verdict job asks for `contents`, `pull-requests` and `actions` write (`src/kit.ts:192-285`, C-318). Whether a repo-level default can lower that is UNVERIFIED.

**F. The token the Worker uses.**
- The Worker holds one static token in the secret `GITHUB_TOKEN` (C-318 section 3). The value cannot be read back. Look: Cloudflare dashboard > Workers & Pages > the panel Worker > Settings > Variables and Secrets (confirms the name exists, not the contents). To see the token's grants: GitHub > your avatar > Settings > Developer settings > Personal access tokens, then Fine-grained tokens or Tokens (classic); open the one you created for the Worker.
- Fine-grained token: note "Repository access" (all, or the listed repos) and these Repository permissions: Contents, Pull requests, Actions, Workflows (each should read "Read and write"). Also its expiry date.
- Classic token: note the scopes; `repo` and `workflow` are the ones that match the operations C-318 lists (inference, not from source).
- If the owner of the token is an organisation resource, check the org's approval of fine-grained tokens.
- Fill: `token type: ___ ; repo access: ___ ; Contents/PRs/Actions/Workflows: ___ ; expires: ___`

**G. Is the deployed Worker built from the current source?**
- Look: Cloudflare dashboard > the Worker > Deployments (deploy time and, if shown, the version). Compare with the date of the latest commit on `abbashaji/panel` main that contains `src/kit.ts`. The panel route `/panel/api/version` (`src/panel/router.ts:42-48`) exists; what it returns was not read (UNVERIFIED).
- Also: C-318 saw that its chat's connector listed no `next_work` tool and no PROJECT block, although the source serves both. In the connector settings of your Claude account, refresh or reconnect the connector and see whether `next_work` appears.
- Fill: `last deploy: ___ ; matches source with kit.ts: yes/no/unknown ; next_work visible: yes/no`

## NP-1 Which gate checks plan and genesis pull requests?

- **Still open:** G1, G2 or G3 (D, NP-1).
- **What the checks changed:**
  - F: the engine questions D left open are answered locally. A `genesis/I-001` PR titled `genesis(I-001): an idea` is accepted; a title without the prefix is refused. A plan whose planned cell has no `acceptance` is refused. No command runs for an accepted genesis or plan PR.
  - F, new: a valid first plan PR is refused when the trusted checkout has no `cells/` directory and accepted when `cells/.gitkeep` exists. Not tested: a base holding only `cells/_TEMPLATE.yaml` (which the kit installs, `src/kit.ts:521-540`).
  - C-317: the line that raises the `cells` refusal was **not found**. Likely places, unread: `engine/plan_gate.ts`, `engine/io.ts` (`readCells`). A fix would touch one of those or the install commit; whether they are protected paths is not determined.
  - F: `check` exits 0 even with problems, so a gate must take its verdict from `aggregate` or `all`.
  - Still true from D: only `cell/` branches start the gate (`cell-gate.yml:27`). No check showed a workflow starting for `genesis/` or `plan/` in real CI.
- **Only GitHub can show:** facts C, E. Also: Actions tab > a past run of `cell-gate`, to read the exact job names that branch protection would list as required checks. A required check that never runs on `genesis/` or `plan/` PRs would block those PRs from merging (inference).
- **Line to fill when you decide:** the `Owner choice:` line under NP-1 in D. Not filled here.

## NP-2 How do installed repos get kit updates?

- **Still open:** U1, U2 or U3, and whether to migrate or reinstall repos that still hold the Python kit (D, NP-2).
- **What the checks changed:**
  - C-318: `init_blueprint` with `upgrade:true` rewrites all kit files except `blueprint.yaml`, `cells/_TEMPLATE.yaml`, `docs/decisions.md`. It only writes; it deletes nothing, so Python files of an older install would stay (`src/engine.ts:44-51`).
  - C-318: the installed version is recorded in `.github/blueprint-kit.version` (`src/engine.ts:23,50`), not the `blueprint-kit.json` that the proposal names (SM difference 1).
  - Unchanged: workflow lines are protected-file edits you must merge.
- **Only GitHub or the Worker can show:**
  - How many repos hold the Python kit. Look: for each repo under `github.com/abbashaji`, check whether `.github/blueprint-kit.version` exists and whether a `tools/` folder with Python gate files exists (an older install; this file test is an inference, no file says it). Fill: `repos with Python kit: ___ ; repos with kit.ts kit: ___`
  - Fact F: pushing changes to `.github/workflows/**` needs the token's Workflows permission (fine-grained) or `workflow` scope (classic). This is inference from C-318.
  - Fact C: whether an update PR can be merged by you under the branch rules.
- **Line to fill when you decide:** `Owner choice:` under NP-2 in D. Not filled here.

## NP-3 Where does the idea paragraph live?

- **Still open:** N1, N2 or N3, and the size cap (D, NP-3).
- **What the checks changed:** F, install step: Git does not track empty folders, so the install commit needs a file under `cells/`. F also warns that "genesis done" is computed from the merge subject `genesis(I-001):`; no check tested a real merge.
- **Only GitHub can show:** fact D. If the default squash subject is not the PR title, the merged commit may not read `genesis(I-001): ...` (inference from D's own note); the setting may need to change, which only you can do in Settings > General > Pull Requests. Also fact C (whether a PR is the only way into main).
- **Line to fill when you decide:** `Owner choice:` under NP-3 in D. Not filled here.

## NP-4 Which credential, and who creates the repo?

- **Still open:** P1, P2 or P3, and whether New project asks for the admin key again (D, NP-4).
- **What the checks changed:**
  - C-318: one static token in the secret `GITHUB_TOKEN` (`src/tools.ts:32`; `wrangler.toml:11`). `Env` has no GitHub App fields (`src/tools.ts:27-38`), so P3 would be new code. Token type and grants: UNVERIFIED.
  - C-318: the Worker only accepts repos matching `ALLOWED_REPOS = "abbashaji/*"` (`wrangler.toml:19`). That is separate from what the token can reach.
  - C-318 (inference): the code needs Contents, Pull requests and Actions write, plus Workflows for `.github/workflows/**`. A fine-grained token limited to listed repos would not reach a new repo until you add it.
  - SM: the panel route `POST /panel/api/init-blueprint` already exists and needs the admin key (`src/panel/owner_routes.ts:109-111`). That key is entered in the panel dialog, never in chat.
  - F: no install commit has been pushed to a new repo in any check.
- **Only GitHub can show:** facts F and C. Extra look: repo > Settings > Collaborators and teams (who can push), and for a fine-grained token its "Repository access" list (does it say "All repositories" or name each).
- **Line to fill when you decide:** `Owner choice:` under NP-4 in D. Not filled here.

## NP-5 How does a new repo reach the engine?

- **Still open:** E1, E2 or E3 (D, NP-5).
- **What the checks changed:**
  - C-318: every install uses the defaults `abbashaji/panel` at tag `gate` (`src/kit.ts:6-7`); `init_blueprint` takes no engine parameter (`src/tools.ts:369-372`), so another engine repo needs a code change.
  - D (kit.ts:95,150,220): the workflows check the engine out with no token.
  - F: the check ran this branch's engine, not the engine at tag `gate`.
- **Only GitHub can show:** facts A and B. If the panel repo is private, a workflow in another repo cannot fetch it with its own default token (inference; D states the same problem). Look also at repo > Settings > Actions > General > "Access" (this appears for private repos and says whether other repos may use its actions); it concerns actions, not checkout, so treat it as context only.
- **Line to fill when you decide:** `Owner choice:` under NP-5 in D. Not filled here.

## NP-6 Which text is right about the kit?

- **Still open:** the OD-1 amendment (Python gate) or `src/kit.ts` (TypeScript engine) (D, NP-6).
- **What the checks changed:**
  - C-318: in source, `init_blueprint` installs exactly the `kit.ts` set: four workflows, `BLUEPRINT.md`, `blueprint.yaml`, `cells/_TEMPLATE.yaml`, `docs/decisions.md`, plus the version marker. No Python gate and no engine copy; the workflows check the engine out at run time (`src/kit.ts:1-3`, `src/engine.ts:28-57`).
  - C-318: the comment "workflows, tools" at `src/engine.ts:26-27` does not match those files.
  - Still UNVERIFIED: whether the deployed Worker was built from this source, and which repos still hold a Python kit.
- **Only the deployed Worker or GitHub can show:** facts G and the repo count under NP-2.
- **Line to fill when you decide:** `Owner choice:` under NP-6 in D. Not filled here.

## Q7 Does a New project button or page already exist in the panel?

- **Still open:** yes or no (D, Q7).
- **What the checks changed:** SM answers **no** for every panel file read: no New project button, page, dialog or palette entry. Only the server side exists (`POST /panel/api/init-blueprint`, `src/panel/owner_routes.ts:26,90,173-176`; MCP tool `init_blueprint`, `src/tools.ts:105,369-372`). No client file read calls that route. The search was by reading files, not text search, and some files were not read (for example `web/src/launch/index.tsx`, `web/src/shell/ProposalsCard.tsx`, `genesis_model.ts`, and the folders `web/src/graph/`, `table/`, `inspector/`).
- **Only the deployed panel can show:** open the deployed panel, sign in, and look at the header, the sidebar, the command palette, Settings and the Inbox, Status and Team tabs for any New project or install entry. Also check the Inbox for a "Genesis due" section with a Start link (it shows only when `inbox.genesis_due` is set; how the Worker sets it is UNVERIFIED). Fill: `New project control seen in deployed panel: yes (where) / no`. Note the built SPA in `web/dist` was not compared with the source.
- **Line to fill when you decide:** `Owner choice:` under Q7 in D. Not filled here.
