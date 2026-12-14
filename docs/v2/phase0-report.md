# Phase 0 report: one TypeScript engine

Status: complete on 2026-12-11. This file is the record for any fresh chat.

## What was delivered
- The gate is now TypeScript under `engine/`: `io.ts` (config, cells and git on disk), `gate_core.ts` (static checks, command runner, summary), `gate.ts` (command line: modes all, check, run-one, aggregate) and `validate_graph.ts`. The rules themselves stay in `src/plan.ts`, shared with the Worker.
- Wave A cells C-122 to C-129 built it: handoff docs, the four engine modules, two parity cells and the cutover pack.
- Parity proof: 45 scenarios (30 static, 15 acceptance) ran the Python gate and the TypeScript gate side by side and compared exit codes, stdout and parsed JSON.
- The owner did the cutover on 2026-12-11: new workflows, Python tools removed, golden fixture tests kept.

## How the gate runs now
- Every workflow checks the engine out from the git tag `gate`. The plan and the config come from the default branch.
- `engine/`, `src/plan.ts`, `package.json` and `package-lock.json` can change on main through cells. A change reaches the gate only when the owner moves the tag.
- To promote: review `git diff gate..main -- engine src/plan.ts package.json package-lock.json`, then `git tag -f gate <sha>` and `git push -f origin gate`.
- Protecting those paths with `protected_paths` is not possible: merged cells C-123 to C-128 own them and cells are immutable, so the plan would become invalid.
- This cell, C-130, is the first one to pass through the new gate.

## Verification
- The cutover patch applied to a fresh clone of the repository without errors.
- The type check was clean and 549 tests passed on Linux, with the same 4 skips as before.
- The real plan of 128 cells validated with the TypeScript tool, run from a tag checkout while the plan came from main.

## Known issues
- On Windows a few tests fail because they run POSIX commands such as `sleep`, or compare against LF line endings. The Linux CI is the gate that counts.
- The Python gate no longer exists in this repository, but `src/kit.ts` still ships the Python kit to other repositories. Do not run `init_blueprint` on this repository: its update mode would restore the Python workflows.
- The admin key used during this work was exposed in chats and should be rotated.

## Follow-ups for wave B
- Skip the POSIX-only tests on win32 so local runs on Windows are clean.
- Migrate the kit that `init_blueprint` installs to the TypeScript engine and the pinned tag.
- Create a staging Worker (own name, KV namespace and Durable Object) before phase 1.
- Add a panel Inbox item that shows pending gate changes between the tag and main, with a one-click promote.
- Phase 1 then follows: artifact kinds, approvals, decisions inbox, removal of `admin_key` from tools, teammate invites.
