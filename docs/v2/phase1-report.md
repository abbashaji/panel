# Phase 1 report: artifacts, approvals and the decisions inbox

Status: built; owner drill and release pending. This file is the record for any fresh chat.

## What was delivered
- Artifact kinds and content-addressed approvals: `src/artifacts.ts` (kinds, front matter, validators) and `src/approvals.ts` (approval records). The gate imports both.
- Automatic protection: once the gate runs this code, a PR that touches an approved path or `approvals/` fails (see `docs/v2/owner-steps-gate-protection.md`).
- Panel owner routes for approvals, gate promote, invites, plan publish, takeover and init-blueprint, plus the `inbox` and `status` state fields (`docs/v2/api-wave-b.md`).
- Teammate invites: single use, with a name and a repo scope, entered on the connector sign-in page.
- Staging Worker owner steps and deploy script (`deploy/staging/OWNER-STEPS.md`, `scripts/deploy-staging.sh`).
- Owner steps for registration and the v1.1.0 release (`docs/v2/owner-steps-phase1.md`) and the owner drill (`docs/v2/phase1-drill.md`).

## How it runs
- The owner approves in the panel Inbox. Each approval writes one `approvals/A-NNNN.yaml` that pins the blob sha. Plans are approved by publishing them.
- To change an accepted decision, write a new decision with `supersedes:`.
- Approvers default to `owner`. Every owner grant carries the single identity `owner`, so `approvers` must stay `[owner]` for now.
- The gate runs from the git tag `gate`, so the new behaviour applies only after the owner moves the tag. Review `src/artifacts.ts` and `src/approvals.ts` together with `engine/`, `src/plan.ts` and the package files.
- Production is deployed only from a tag, by the owner.

## Verification
- `docs/v2/phase1-drill.md` names `test/phase1_drill.test.ts` as the automated part of the drill. This report records no test run or test count.
- The owner drill (8 checks) has no results recorded.

## Known issues
- Owner steps with no record of completion here: move the tag `gate`, add `artifact_kinds` and `approvers` to `blueprint.yaml`, approve D-001 to D-008, close `docs/decisions.md`, rotate the exposed admin key, create and check the staging Worker, tag and release v1.1.0.
- `docs/v2/api-wave-b.md` lists `engine/`, `src/plan.ts` and the package files as the gate files that raise `pending_gate`. It does not list `src/artifacts.ts` or `src/approvals.ts`, which the gate also imports. As documented, a change to only those two would not show in the Inbox.
- The server cannot tell a key held in tab memory from a re-entered one. Re-entry for high-risk actions is up to the panel.

## Follow-ups
- Run the owner steps in `docs/v2/owner-steps-phase1.md`, then the drill in `docs/v2/phase1-drill.md`.
- Check whether `pending_gate` should also cover `src/artifacts.ts` and `src/approvals.ts`.
- The wave B proposal also planned a Windows test cleanup and the migration of the `init_blueprint` kit to the TypeScript engine. Their results were not checked for this report.
