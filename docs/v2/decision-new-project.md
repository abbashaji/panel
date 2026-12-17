# Decision sheet: New project

For the owner. All choices below were accepted by the owner on 2026-12-12 on Claude's recommendation; the evidence is in each Owner choice line. Sources: `proposal-new-project.md` (P) and `phase4-workflow-check.md` (W). **UNVERIFIED** = not confirmed in those files.

## NP-1 Which gate checks plan and genesis pull requests?
- Options: **G1** one gate for `cell/`, `plan/`, `genesis/`; **G2** one workflow per kind; **G3** gate only `cell/`, rely on owner approval.
- Recommendation (P 1.2): G1.
- Changed by W: today only `cell/` branches start the gate (`cell-gate.yml:27`), so a genesis PR gets no check and no merge. G1 means editing that one line. Two things W could not settle, both in `engine/gate.ts`: whether the engine accepts a `genesis/` branch and `genesis(I-NNN):` title, and whether a plan with no acceptance commands passes and merges. Recommendation stands, with these as open risks.
- Blocked until answered: gated genesis and plan PRs, so the interview and plan steps of New project.

Owner choice: **G1**. The branches `cell/`, `plan/` and `genesis/` start the one gate; edit the condition in the kit template and in this repository (protected workflow files, owner commit). The merge passes the subject explicitly (`gh pr merge --squash --subject <PR title>`), so a repository's squash default cannot change it.

## NP-2 How do installed repos get kit updates?
- Options: **U1** by hand; **U2** panel "Update kit" opens a PR; **U3** thin stubs calling reusable workflows. Also: migrate or reinstall repos that still hold the Python kit (first: how many exist?).
- Recommendation (P 1.3): U2.
- Changed by W: nothing. It only confirms the workflow lines are protected-file edits the owner must merge.
- Blocked until answered: the Update kit action and the kit version marker file.

Owner choice: **U1** now. `founder` is the only other repository known to hold the Python kit: migrate it by hand once. Build the Update kit button (U2) only when more than two repositories exist.

## NP-3 Where does the idea paragraph live?
- Options: **N1** verbatim in `intents/I-001.md`, gate checks it stays unchanged; **N2** two files; **N3** in KV only. Also the size cap (P assumes 4 KB).
- Recommendation (P 2.2): N1, 4 KB.
- Changed by W: "genesis done" is computed from the merge subject `genesis(I-001):`, but W could not confirm the squash-merge subject setting (UNVERIFIED), so that rule may need a repo setting.
- Blocked until answered: the install commit's intent file, the engine validator rule and the genesis chat's input.

Owner choice: **N1**, verbatim in `intents/I-001.md`, 4 KB cap. The install commit includes `cells/.gitkeep`. The squash-subject risk is closed by the explicit `--subject` of NP-1.

## NP-4 Which credential, and who creates the repo?
- Options: **P1** owner creates the empty repo and adds it to the token; **P2** the Worker creates it; **P3** a GitHub App. Also: does New project ask for the admin key again?
- Recommendation (P 3.4): P1; revisit P3 with per-person grants.
- Changed by W: nothing found. W did not read branch protection or required checks, which could block pushing the install commit to `main` (UNVERIFIED).
- Blocked until answered: the New project form and its install step.

Owner choice: **P1**. The owner creates the empty repository and adds it to the token. New project does not ask for the admin key again: the panel session and the typed key of the approval flow are enough. Revisit a GitHub App (P3) when per-person grants are used.

## NP-5 How does a new repo reach the engine?
- Options: **E1** small public engine repo; **E2** make `abbashaji/panel` public; **E3** a read token as a secret in each repo. First check whether `abbashaji/panel` is public (UNVERIFIED).
- Recommendation (P 3.3): E1 only if the panel repo is private; nothing if it is public.
- Changed by W: the kit workflows check the engine out by repo and tag (`kit.ts:95,150,220`), with no token. This confirms the problem for a private engine repo.
- Blocked until answered: any install into a private repo, since its gate could not fetch the engine.

Owner choice: nothing to build. `abbashaji/panel` is public (an anonymous clone succeeded on 2026-12-12), so installed repositories fetch the engine by tag without a token (E2 already holds). Choose E1 only if the panel repository ever becomes private.

## NP-6 Which text is right about the kit: the OD-1 amendment or `src/kit.ts`?
- Options: the amendment (kit still ships the Python gate) or `kit.ts` (TypeScript engine, no `tools/**`).
- Recommendation (P 1.1, F2): treat `kit.ts` as current, but that is UNVERIFIED.
- Changed by W: W read the `kit.ts` templates and they call the TypeScript engine by tag. That supports `kit.ts` but does not show what the deployed Worker installs.
- Blocked until answered: the whole install design (P assumes `kit.ts`) and the Python-kit migration.

Owner choice: `src/kit.ts` is current: on `main` it has no Python gate references and four engine references. The OD-1 amendment text was stale and is corrected in `docs/v2/decisions.md`. The deployed Worker installs the new kit only after the next release, so verify after releasing v1.2.0.

## Q7 (extra) Does a New project button or page already exist in the panel?
- Options: yes (build on it); no (build it).
- Recommendation: none. Neither file says; the panel source was not read for this sheet, so this is UNVERIFIED. Check the panel, or ask for a cell that reads it.
- Changed by W: nothing.
- Blocked until answered: whether the New project form and the Start card are new work or a change to existing work.

Owner choice: no. The text 'New project' does not appear in the panel source. A genesis start card exists in `web/src/inbox/InboxLauncher.tsx`, so build the New project form and reuse that card.
