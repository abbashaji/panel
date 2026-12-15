# Wave B: phase 0 follow-ups and the first part of phase 1
Final: no

| id | title | depends on | outputs |
|---|---|---|---|
| C-151 | Make the test suite clean on Windows | every existing cell, including C-140 | test/support/platform.ts, .gitattributes |
| C-141 | Add the staging Worker configuration and owner steps | none | deploy/staging/wrangler.staging.jsonc, deploy/staging/OWNER-STEPS.md, scripts/deploy-staging.sh |
| C-142 | Migrate the kit that init_blueprint installs to the TypeScript engine and the gate tag | C-151 | src/kit.ts, test/kit_engine.test.ts |
| C-143 | Artifact kinds and content-addressed approvals as pure shared modules | C-142 | src/artifacts.ts, src/approvals.ts, test/artifacts.test.ts, test/approvals.test.ts |
| C-144 | Gate protects approved paths and approvals/ automatically | C-143 | engine/gate_core.ts, engine/io.ts, test/gate_protection.test.ts, docs/v2/owner-steps-gate-protection.md |
| C-145 | Owner actions, computed status view and pending gate changes as Worker core | C-143 | src/owner_actions.ts, src/status_view.ts, src/gate_pending.ts, 3 test files |
| C-146 | Per-teammate invites and grants | C-141, C-142 | src/invites.ts, src/auth.ts, test/invites.test.ts, test/auth_grants.test.ts |
| C-147 | Wire the Worker routes, state fields and invite sign-in | C-145, C-146 | test/worker_routes.test.ts, docs/v2/api-wave-b.md |
| C-148 | Remove admin_key from every connector tool | C-147 | test/no_admin_key.test.ts |
| C-149 | Panel Inbox, status view, gate promote and Team page | C-148 | test/panel_inbox.test.ts |
| C-152 | Plan wave C (rest of phase 1 and phase 2) | C-144, C-149, C-151 | proposals/wave-c/PROPOSAL.md |

## Scope
Follow-ups from docs/v2/phase0-report.md: C-151 (Windows tests), C-141 (staging Worker), C-142 (kit migration), and the gate-pending part of C-145 and C-149 (the Inbox item with promote).

Phase 1 of docs/v2/design-brief.md as decided in docs/v2/decisions.md: artifact kinds and content-addressed approvals (C-143), automatic protection (C-144), decisions inbox and computed status view (C-145, C-149), per-teammate invites and grants (C-146, C-147, C-149), removal of admin_key from every connector tool (C-148).

## What remains of phase 1 (planned in wave C by C-152)
- Registering artifact_kinds, context-free approvers and the first decisions in blueprint.yaml: blueprint.yaml is protected, so this is an owner commit prepared as owner steps.
- Converting OD-1 to OD-8 into decision artifacts for the owner to approve in the panel, and retiring docs/decisions.md as the only log.
- The phase 1 acceptance drill, docs/v2/phase1-report.md, the update of the phase table in docs/v2/CONTINUE.md, and the v1.1.0 release steps.
- Anything the cells below report through feedback.

## Order and ownership
The plan validator treats a directory in allowed_paths as owning everything under it. C-151 owns test/, so every cell that adds a test file depends on it, directly or through C-142. C-147, C-148 and C-149 each own src/ and run one after another. C-144, C-145 and C-146 run in parallel after C-143 and share no path.

## Decisions honoured
- OD-2: no key is stored. Every owner POST carries the key in its body only; promote and takeover and plan approval re-enter it in the panel (C-147, C-149).
- OD-3: the Steward and its one-time code are not touched. If a tool still needs admin_key for a flow that has no panel replacement, C-148 stops with feedback and does not improvise.
- OD-4: no rename of cell/C-NNN branches or cell(C-NNN): subjects.
- OD-5: approvals honour an approvers list, default the owner only (C-143, C-145).
- OD-6: staging configuration is planned before the cells that change authentication (C-146 depends on C-141). The owner creates the staging Worker before the v1.1.0 release.
- OD-7: invites and grants with a name and a repo scope (C-146, C-147, C-149).
- OD-8: C-142, C-143, C-144 and C-145 change engine/ or src/ and reach the gate only when the owner moves the tag gate. C-144 writes an owner-steps file for that.

## Assumptions and unverified points
- Ids: C-140 was taken by another cell while this wave was planned, so the wave uses C-141 to C-149 and C-151, the Windows tests cell, ordered after every existing cell including C-140. The closing cell is C-152 so that the last cell is the Plan wave cell the validator requires; C-150 is left unused. The validator is the check.
- [UNVERIFIED] The names of the Worker, connector-tool and panel source files. Only src/auth.ts, src/kit.ts, src/plan.ts, engine/*.ts and the parity tests are named in the docs this cell read. C-147 to C-149 therefore own src/ as a directory and tell the agent where to start.
- [UNVERIFIED] That the Worker's GitHub token may commit to approvals/ and move the tag gate. C-145 uses an injected client and falls back to printing the owner commands. The design brief lists the commit permission as unverified.
- [UNVERIFIED] That wrangler accepts a .jsonc configuration in the owner's installed version. C-141 matches the format of the production configuration if it differs.
- Open choice for the owner, not decided here: where a consuming repository checks out the engine from. C-142 makes the engine repository and tag parameters of the kit, defaulting to abbashaji/panel and the tag gate, and states that default in its test. If that repository is private, other repositories cannot read it.
- Assumed default, revisable: invites expire after 7 days (C-146). The value is a parameter.
- The files above that cells modify but do not list as outputs (existing tests, Worker modules) are covered by allowed_paths.

## Owner steps
1. Publish this proposal from the panel.
2. Before the release: create the staging Worker by following deploy/staging/OWNER-STEPS.md once C-141 has merged.
3. After C-142 to C-145 merge: review git diff gate..main for engine, src/plan.ts and the package files, then move the tag as in docs/v2/phase0-report.md. The gate protection of C-144 is inactive until then.
4. Read docs/v2/owner-steps-gate-protection.md after C-144 for any workflow change it asks for.
