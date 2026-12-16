# Phase 2 report: next_work, context delivery and entry routes

Status: built; owner drill and release pending. This file is the record for any fresh chat.

## What was delivered
- `next_work`: takes no arguments, takes identity from the connector grant, resumes the holder's claim on a repeat call. `next_cell` stays as an alias with its arguments.
- PROJECT block on claim replies, built by `src/context.ts` from `context:` and `context_budget_kb` in `blueprint.yaml`.
- One constant prompt, `Call next_work and follow it.`, held in `src/prompt.ts`.
- `NO_CLAIM: call next_work` answer from tools that act on a claimed cell.
- Start link `/go/<owner>/<name>`, redirecting to `claude.ai/new` with the constant prompt.
- Owner steps (`docs/v2/owner-steps-phase2.md`) and owner drill (`docs/v2/phase2-drill.md`).

## Verification
- Automated coverage is in `test/next_work.test.ts` and `test/entry_routes.test.ts`. This report was written from reading those files and records no test run.
- The owner drill has no results recorded.

## Known issues
- The start link validates `<owner>/<name>` but the redirect carries only the constant prompt, so the repo in the link does not reach the chat. Which repo is claimed depends on the grant and `next_work`.
- The design brief asks `next_work` to schedule across every repo in the grant. The tests read for this report use a single default repo; cross-repo scheduling was not verified.
- `next_work` tests cover build items only. Plan and genesis items belong to phases 3 and 4.
- The header comment of `src/context.ts` still says 'Not wired yet', while `test/next_work.test.ts` expects the PROJECT block on claims.

## Follow-ups
- Run the owner steps, then the drill.
- Decide whether the start link should select the repo, and verify or plan cross-repo scheduling.
- Correct the stale comment in `src/context.ts` in a cell that owns that file.
