# Map: the whole process and where it stands

Read this when you feel lost. It is written for the owner and for any fresh chat.
Status is as of wave J (cell C-339, main 3db7d58). The phase table in `CONTINUE.md` is the live record.

## What this is
The Blueprint Panel builds projects with stateless chats and git as the only memory. Panel v2 adds what was missing before the first cell: starting a project, planning waves, approvals and engine-delivered context. We build v2 with the panel itself.

## Who does what
| Role | Who | What |
|---|---|---|
| Owner | you | Judgment only: state the idea, approve decisions, publish proposals, promote gate changes, release, run drills with real data |
| Cell chat | a teammate, any fresh chat | `next_work`, one cell, then stop |
| Planner chat | any fresh chat | runs a planning cell, writes a proposal, never publishes |
| Reviewer chat | any fresh chat | reviews gate changes or a proposal when asked (prompts below) |

Nobody needs the chat that built this. Everything it knew is in this repository.

## The three loops
1. **Wave loop** (automatic except one click): a planning cell writes `proposals/<wave>/`, you click Publish in the panel, teammates run the cells, the last cell plans the next wave.
2. **Release loop** (yours, after each phase): review gate changes (`gate-review.md`), move the tag `gate`, tag the next version, `bash scripts/release.sh` in Git Bash, check the connector in a fresh chat, run the drill and record it in the phase report.
3. **Safety net**: the gate runs from the tag `gate`; `main-health` runs every check on every push to main.

## The programme
Phase 0 one TypeScript engine. 1 approvals, inbox, no admin key. 2 `next_work` and context. 3 intents and plan approval. 4 genesis and New project. 5 triage (optional). Design: `design-brief.md`. Decisions: `decisions.md`.

## Where we stand (wave J merged)
- Phases 0 to 3 are done. Phases 1 to 3 shipped as v1.2.0.
- Phase 4 (genesis and New project) is built and merged by waves F to J. It is not released: the deployed Worker is v1.2.0.
- The tag `gate` is current (it includes C-325). No gate review is pending.
- Wave K is proposed, not published: two read-only check cells and a cell that plans wave L. Suggested: do not publish it yet. The phase 4 drill answers most of what it asks.

## What to do next (owner)
Exact commands: `phase4-close.md` and `owner-steps-new-project.md` (their version numbers are corrected: phase 4 is v1.3.0).
1. Edit the merge step of `.github/workflows/cell-checks.yml`: pass `--subject "$PR_TITLE"` with the `PR_TITLE` env line (section Exact edits). The `cell-gate.yml` trigger edit is already done.
2. Tag `v1.3.0` on the green main commit and run `bash scripts/release.sh` in Git Bash.
3. In a fresh chat say `Call next_work and follow it.` It must answer CLAIMED, RESUME or nothing ready.
4. Follow the Owner checklist, the Founder migration and the Drill of `owner-steps-new-project.md`. Write the results in `phase4-report.md` under Drill results.
5. Update the phase 4 row of `CONTINUE.md`, then decide about wave K.

## Ask a fresh chat (copy these)
| You want | Say |
|---|---|
| Where are we, what next | Read docs/v2/MAP.md and docs/v2/CONTINUE.md in abbashaji/panel. Tell me where we are and the next three steps. |
| Review gate changes | Run `python3 scripts/gate-diff.py origin/main > gate-diff.txt`, attach it with docs/v2/gate-review.md, and ask: should I move the tag gate? |
| Check a proposal before Publish | Read docs/v2/proposals.md and the files of proposals/<wave> (attach them if the chat cannot read the repository). Check every cell's goal, allowed paths and acceptance commands for mistakes and danger, then say publish or fix. |
| Run a cell | Call next_work and follow it. |

A chat that cannot read the repository or run code can still do all of these if you attach the files or outputs.

## What a fresh chat does not know
It knows this repository, not the conversations. The traps learned the hard way are in `lessons.md`. Read it before advising on a release or a gate change.
