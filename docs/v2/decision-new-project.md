# Decision sheet: New project

For the owner. Nothing here is decided; every `Owner choice:` line is empty on purpose. Sources: `proposal-new-project.md` (P) and `phase4-workflow-check.md` (W). **UNVERIFIED** = not confirmed in those files.

## NP-1 Which gate checks plan and genesis pull requests?
- Options: **G1** one gate for `cell/`, `plan/`, `genesis/`; **G2** one workflow per kind; **G3** gate only `cell/`, rely on owner approval.
- Recommendation (P 1.2): G1.
- Changed by W: today only `cell/` branches start the gate (`cell-gate.yml:27`), so a genesis PR gets no check and no merge. G1 means editing that one line. Two things W could not settle, both in `engine/gate.ts`: whether the engine accepts a `genesis/` branch and `genesis(I-NNN):` title, and whether a plan with no acceptance commands passes and merges. Recommendation stands, with these as open risks.
- Blocked until answered: gated genesis and plan PRs, so the interview and plan steps of New project.

Owner choice:

## NP-2 How do installed repos get kit updates?
- Options: **U1** by hand; **U2** panel "Update kit" opens a PR; **U3** thin stubs calling reusable workflows. Also: migrate or reinstall repos that still hold the Python kit (first: how many exist?).
- Recommendation (P 1.3): U2.
- Changed by W: nothing. It only confirms the workflow lines are protected-file edits the owner must merge.
- Blocked until answered: the Update kit action and the kit version marker file.

Owner choice:

## NP-3 Where does the idea paragraph live?
- Options: **N1** verbatim in `intents/I-001.md`, gate checks it stays unchanged; **N2** two files; **N3** in KV only. Also the size cap (P assumes 4 KB).
- Recommendation (P 2.2): N1, 4 KB.
- Changed by W: "genesis done" is computed from the merge subject `genesis(I-001):`, but W could not confirm the squash-merge subject setting (UNVERIFIED), so that rule may need a repo setting.
- Blocked until answered: the install commit's intent file, the engine validator rule and the genesis chat's input.

Owner choice:

## NP-4 Which credential, and who creates the repo?
- Options: **P1** owner creates the empty repo and adds it to the token; **P2** the Worker creates it; **P3** a GitHub App. Also: does New project ask for the admin key again?
- Recommendation (P 3.4): P1; revisit P3 with per-person grants.
- Changed by W: nothing found. W did not read branch protection or required checks, which could block pushing the install commit to `main` (UNVERIFIED).
- Blocked until answered: the New project form and its install step.

Owner choice:

## NP-5 How does a new repo reach the engine?
- Options: **E1** small public engine repo; **E2** make `abbashaji/panel` public; **E3** a read token as a secret in each repo. First check whether `abbashaji/panel` is public (UNVERIFIED).
- Recommendation (P 3.3): E1 only if the panel repo is private; nothing if it is public.
- Changed by W: the kit workflows check the engine out by repo and tag (`kit.ts:95,150,220`), with no token. This confirms the problem for a private engine repo.
- Blocked until answered: any install into a private repo, since its gate could not fetch the engine.

Owner choice:

## NP-6 Which text is right about the kit: the OD-1 amendment or `src/kit.ts`?
- Options: the amendment (kit still ships the Python gate) or `kit.ts` (TypeScript engine, no `tools/**`).
- Recommendation (P 1.1, F2): treat `kit.ts` as current, but that is UNVERIFIED.
- Changed by W: W read the `kit.ts` templates and they call the TypeScript engine by tag. That supports `kit.ts` but does not show what the deployed Worker installs.
- Blocked until answered: the whole install design (P assumes `kit.ts`) and the Python-kit migration.

Owner choice:

## Q7 (extra) Does a New project button or page already exist in the panel?
- Options: yes (build on it); no (build it).
- Recommendation: none. Neither file says; the panel source was not read for this sheet, so this is UNVERIFIED. Check the panel, or ask for a cell that reads it.
- Changed by W: nothing.
- Blocked until answered: whether the New project form and the Start card are new work or a change to existing work.

Owner choice:
