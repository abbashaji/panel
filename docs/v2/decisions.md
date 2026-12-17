# Panel v2: decisions OD-1 to OD-7

Decided on 2026-12-11 by the planning chat (Claude) under the owner's explicit delegation: 'you decide the best recommendation for each decision'. These are recorded here because `docs/decisions.md` is owner-only. The owner may confirm them by appending one line per decision there (see `owner-steps.md`). Until then treat them as decided for planning, and revisable by the owner at any time.

Two decisions differ from the first draft of the design brief. The reasons are given under OD-4 and OD-6.

## OD-1 Phase 0 first: one TypeScript implementation of the gate
Decision: yes, phase 0 comes first, scoped as follows. The TypeScript gate lives under `engine/` and reuses the rules already in `src/plan.ts`. The Python gate stays as the oracle until parity tests prove the two equal on at least 36 scenarios. The cutover edits protected files (`.github/**`, `tools/**`), so it is one owner commit prepared by cell C-129. There is no bundler: Node runs TypeScript directly (type stripping), exactly as `node --test test/*.test.ts` already does in the panel's own CI. `tools/next_cell.py` is not ported: it is a local reference implementation and the connector is the supported route.
Why: the gate is small (about 250 lines of Python on top of `src/plan.ts`, which is already a parity-tested port). Every validator that phases 1 to 4 add would otherwise be written twice. The parity machinery already exists.

## OD-2 Approval authentication
Decision: the admin key is held in the browser tab's memory for approvals of intents and decisions. Approving a plan always re-enters the key, because a plan authorises commands that run in CI. Force takeover and any other destructive action also re-enter it.
Why: approvals are frequent and low risk for text artifacts; plans carry code execution authority.

## OD-3 Steward becomes a triage work kind
Decision: yes, in phase 5, after planning exists. Until then the Steward and its one-time code stay unchanged.
Why: removing privilege from chats is right, but the Steward is the only recovery path today. Do not remove it before its replacement works.

## OD-4 No namespace rename (revises the draft)
Decision: do not rename `cell/C-NNN` or the `cell(C-NNN):` commit subjects. New kinds get their own namespaces: `plan/W-NNN` and `genesis/I-NNN`, with merge subjects `plan(W-NNN):` and `genesis(I-NNN):`.
Why: reading the gate code showed that merged status is computed from the `cell(C-NNN):` subject of squash-merge commits. A rename would need a history migration for all 121 existing cells and gains nothing: per-kind namespaces are just as explicit. The draft's 'yes, in phase 2' is withdrawn.

## OD-5 Approvers
Decision: support an `approvers` list in `blueprint.yaml`; the default is the owner only. Identity comes from the per-teammate grants of OD-7.
Why: cheap once identity exists, and teams will need it.

## OD-6 Develop on main; release from tags (revises the draft)
Decision: build v2 on `main` through the panel's own cells. Tag `v1.0.0` is the rollback. Production deploys only from tags, by the owner running `scripts/release.sh`. A staging Worker (own name, own KV and Durable Object) is created before phase 1, which is the first phase to change authentication and identity. Phase 0 changes no runtime behaviour, so it needs none.
Why: the cell gate merges into the default branch, so a long-lived v2 branch would not receive cells. Deployment is already a manual command, so `main` can run ahead of production safely.

## OD-7 Per-teammate invites and identity in phase 1
Decision: yes. The owner creates an invite per teammate in the panel; the teammate enters it once on the connector sign-in page and her grant carries a name and a repo scope. Every grant is the single identity `owner` today (`src/auth.ts`).
Why: scheduling per person, per-person claim limits, approver lists and the launcher-free entry routes of the brief (section 4.11) all depend on it.

## OD-8 The gate is pinned by a git tag (added 2026-12-11)
Decision: the workflows run the engine from the tag `gate`, not from the default branch. The plan, the config and the protected-path data still come from the default branch. Gate changes reach the gate only when the owner moves the tag.
Why: the first design (protect the engine by path) is impossible once cells that own those paths are merged, and it would also block every future change to the plan rules. A pinned tag protects the safety net without freezing it.

## OD-1 amendment (2026-12-11)
The Python tools in `tools/` and the tests that execute them are deleted at the cutover, but the golden-fixture tests (`parity.test.ts`, `panel_parity.test.ts`, `fixtures.json.gz`) are kept. Correction of 2026-12-12: the kit in `src/kit.ts` installs the TypeScript engine pinned by the tag `gate`, with no Python gate references on main; the deployed Worker installs it only after the next release.

## NP-1 to Q7 accepted (2026-12-12)
The owner accepted Claude's recommendations for the New project choices NP-1 to NP-6 and Q7. They are recorded, with the evidence, in `docs/v2/decision-new-project.md`.
