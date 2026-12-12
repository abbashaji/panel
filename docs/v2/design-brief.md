# Blueprint Panel: upstream architecture

Design brief for `abbashaji/panel`. Written 2026-12-11 by Claude. This repository copy is canonical; the earlier Claude Doc is a draft view. Where `docs/v2/decisions.md` differs, the decisions win (it revises the branch namespaces in 4.4 and the build approach in section 8, both already corrected below).

## 1. Summary
The panel runs a project well once cells exist. It has nothing for what comes before: starting a project, capturing the idea, planning each wave, and approving decisions. Those steps live in a human and in one chat's context, which is the bottleneck the panel was built to remove.

Three engine primitives and one clean-up close the gap:
1. **Artifact kinds with content-addressed approvals.** Intents, plans and decisions are files in git. 'Accepted' means the owner approved that exact version.
2. **A computed work queue.** Genesis, planning and building are work items derived from git state and claimed by stateless chats.
3. **Engine-delivered context.** Every claim response carries the project's context and the decisions in force, so no prompt ever explains the project.
4. **One implementation of the rules**, replacing the Python gate plus its TypeScript port.

Compatibility with existing projects is not a constraint. After this work the owner states the idea once, starts chats with one click, and approves artifacts with one click.

## 2. Problem, with evidence from the founder build
1. **Genesis by hand.** Charter, architecture, glossary and decision drafts were written in one long chat, the only place the plan lived.
2. **Decisions are edited by hand on GitHub.** `docs/decisions.md` is protected, so the owner committed it manually.
3. **Merge is not approval.** Cells auto-merge when acceptance passes. Founder spent a whole ADR (P-011) on this engine question, and the consistency review found it among six severe contradictions.
4. **Planning has no role.** The Steward solves problems; nobody plans waves from state.
5. **Context is re-explained.** 'Read these files first' lives in prompts and in hand-written guides, not in the engine.
6. **A secret reached a chat.** Several connector tools take an `admin_key` parameter, and the key was pasted into a conversation.
7. **Every rule exists twice.** About 1,050 lines of Python (`tools/blueprintlib.py`, `cell_gate.py`, `next_cell.py`, `validate_graph.py`) are mirrored by TypeScript and kept honest by parity tests.

## 3. Principles
1. State is git; status is computed, never stored.
2. Work is a computed queue. A role is a stateless claim over it.
3. Chats hold no privilege. Every privileged act is an owner action that approves one exact artifact version.
4. Human attention goes only to judgment: stating the idea and approving artifacts.
5. The engine, not the prompt, tells a fresh chat what to do and what it must know.
6. Verified and authorized are different. A machine gate says an artifact is valid; only the owner says it is accepted.
7. One implementation per rule. Free-tier cost does not grow: no new polling, no new per-request writes.

## 4. Architecture

### 4.1 Flow
```
owner: idea --> intent (proposed) --Approve--> intent (accepted)
                                                  | computed: plan due
                                                  v
fresh chat --next_work--> plan item --> plans/W-001.yaml (merged, proposed)
                                                  | owner sees graph, paths, commands: Approve
                                                  v
                         cells/ published + approval record, one commit
fresh chats --next_work--> build items --> machine gate --> merged
                                                  | wave complete and plan.continues
                                                  v
                                        plan due again (next wave)
```

### 4.2 Verified and authorized
| | not approved | approved |
|---|---|---|
| merged | **proposed**: visible, never cited as settled | **accepted**: in force, automatically protected |
| not merged | draft on a claim branch | impossible: an approval targets a merged blob only |

The machine gate keeps deciding merge. Approval is a separate, owner-only act.

### 4.3 Artifact kinds and approvals
A project registers artifact kinds in `blueprint.yaml`. The engine ships `intent`, `plan` and `decision`; projects add more (founder adds stage exits and releases). Each kind has a folder, an ID prefix, a validator and an optional side effect on approval.

An **approval** is a small immutable record in `approvals/`, written only by an owner action. It names the target path and the **blob sha** of the exact content approved.
- 'Accepted' is computed: a target is accepted if an approve record exists for its current blob sha. If the file changes, it stops being accepted.
- The gate treats every path with an approval as protected and rejects any PR that touches it or `approvals/`. Protection is computed from approvals, so `protected_paths` is not edited by hand for it.
- Changing an accepted artifact means writing a new one with `supersedes:`. History is never rewritten.
- Decisions in force are computed from accepted `decision` artifacts. The single protected log `docs/decisions.md` is removed.

### 4.4 The work queue
`next_work` replaces `next_cell`. It computes what is claimable from git state and returns one item. Claiming uses the existing atomic branch lock, lease, resume trailers and self-heal, with one branch namespace per kind (`cell/`, `plan/`, `genesis/`); the existing `cell(C-NNN):` merge subjects stay (decision OD-4).

| Kind | Due when | Output | Gate |
|---|---|---|---|
| genesis | the kit is installed and the repo has no accepted intent and no cells | `intents/I-001.md` plus the context files of 4.9 | intent and context validators |
| plan | an accepted intent has no plan, or its last approved plan has `continues: true`, every one of its cells is merged and no later plan exists | `plans/W-NNN.yaml` | plan validator (4.5) |
| build | a published cell is ready | code (today's cells) | acceptance commands |
| triage (optional, phase 5) | stuck cells exist | notes and takeover requests | notes validator |

Item IDs are allocated by the queue, so a chat is told exactly which file to write. Order of return: genesis, then plan, then build by priority, so rare unblocking work is never starved.

### 4.5 Plans and rolling waves
A plan is a bundle of cells in `plans/W-NNN.yaml`, written by a chat and merged by the machine gate like any artifact. It is inert data: it is not in `cells/` and nothing executes from it.

The plan validator is the existing plan validation run as a dry run against current `main`, plus:
- `assumes:` lists the accepted artifacts the plan relies on. **A plan that assumes an unaccepted proposal fails validation.**
- Cell IDs are reserved by the queue; allowed paths may not touch protected or approved paths.
- A plan may not exceed `max_wave_cells`, and every cell must be self-sufficient (goal, read list, outputs, acceptance).

**Approve** (owner action) re-validates against current `main`, commits the cells into `cells/` and the approval record in **one commit**, as `publish_plan` does today. **Reject** stores a note that becomes binding input to the next plan claim for that intent.

### 4.6 Context delivery
`blueprint.yaml` gains an ordered `context:` list and a size budget. Every claim response (build, plan, genesis, triage) starts with a computed **PROJECT** block:
- the context files in order, using the existing outline mode for large files;
- **decisions in force**, one line each, from the `rule:` field of each accepted decision;
- **pending proposals**, listed separately and marked not settled;
- a deterministic digest: wave progress, last merges, open feedback, plans awaiting approval.

The launcher then needs one fixed prompt for every role and every project:

> You work on `<repo>` as `<who>`. Call `next_work` with repo and who. Follow its instructions exactly. If nothing is ready, stop.

### 4.7 Owner surface
The panel gains an **Inbox**: everything waiting on a human judgment, each with one action.
- Proposed intents, plans and decisions: **Approve**, **Reject** (with note) or **Ask for change** (note only). Plans show the cell graph, every allowed path and every acceptance command.
- Feedback cells and triage findings.
- A computed status view of where the project stands.
- Start buttons per role, with a **Plan due** card when the queue says so. The launcher's opt-in auto-send makes this zero clicks.
- **New project**: enter the idea once; the Worker installs the kit and creates the first work item.

### 4.8 No privilege in chats
- No connector tool accepts `admin_key`. `publish_plan`, privileged `takeover` and `init_blueprint` become owner actions in the panel.
- Planner and genesis chats are unprivileged: they claim items and write inside the item's allowed paths.
- Routine reclaim of dead cells already happens through `next_work`. Steward-only powers (force takeover, clear feedback) become Inbox actions; the Steward becomes the optional `triage` kind in phase 5, so the one-time-code mechanism can be deleted.

### 4.9 Genesis
The genesis item's instructions are a generic interview: purpose, users, hard constraints, non-goals, success test. The chat writes `intents/I-001.md` and the files named in `context:` (charter, architecture draft, glossary) and submits. The owner approves the intent. Nothing project-specific is in the engine: a project profile can pre-fill the interview, and `founder` supplies one.

### 4.10 One implementation
The gate becomes TypeScript under `engine/`, reusing `src/plan.ts`. There is no bundler: Node runs TypeScript directly (type stripping), as `node --test test/*.test.ts` already does in the panel's own CI. GitHub runners execute it with Node; the Worker imports the same rules. The Python tools and the parity tests are deleted at the owner's cutover. The rewrite touches the safety net, so it is done first, with the Python gate as the oracle and parity tests over at least 36 scenarios; `tools/next_cell.py` is not ported.

### 4.11 Starting a chat without the launcher
A teammate opens any new chat, types one short word, and the chat claims the highest-priority work she may do. She never writes, finds or updates a prompt. A chat does nothing before a first message, and the connector must be on in that chat, so literally zero input is not possible; one word is the floor.

**The prompt is a constant.** Everything that varies (project, role, kind of work, context) is returned by `next_work`. The constant is one line: *Call `next_work` and follow it.* It never needs updating, so it can live where nobody looks again. The Worker holds it in one place and every route below reads it from there.

| Route | Teammate does | Setup | Works on |
|---|---|---|---|
| Launcher auto-send (existing) | nothing | install the launcher | Windows |
| Start link | opens a bookmark, presses Enter | none | any browser; phone to verify |
| Project instructions | opens a new chat in the project, types 'go' | once per teammate | any |
| Connector self-correction | opens any chat, says anything about work | none | any; model-dependent |

- **Start link.** The Worker serves `/go/<repo>`, which redirects to `claude.ai/new?q=<constant prompt>`, the form the launcher already uses. Bookmark once; show a QR code for phones.
- **Project instructions.** Anthropic's help states that projects exist on every plan (five on the free plan) and that their instructions apply to every chat inside. The panel's Team page shows the constant to paste once.
- **Self-correction.** Tool descriptions name `next_work` as the first call, and any tool called without a claim answers `NO_CLAIM: call next_work`. Not deterministic, so it backs the other routes and never replaces them.

Engine changes this needs:
1. `next_work` with no arguments schedules across every repo the teammate may work on, by priority, skips items reserved for others, and returns one item. Today the Worker has one default repo and no cross-repo queue.
2. Teammate identity comes from the connector grant, not a typed `who`. Today every grant carries the single identity `owner` with empty properties. The owner creates an invite per teammate in the panel; she enters it once on the connector's sign-in page, and her grant carries her name and repo scope.
3. One active claim per person. A repeat call resumes it instead of taking a second item.
4. The first reply starts with `CLAIMED <id>` and the panel shows the claim live, so a chat that silently did nothing is visible within one lease.

Drill: for each route, open 20 fresh chats with the first message 'hi' or 'go'. A route counts only if the chat claims work on its first turn in at least 19.

## 5. Data model
`blueprint.yaml` additions:

```yaml
context:                 # delivered in every claim response, in order
  - docs/charter.md
  - docs/architecture.md
context_budget_kb: 8
artifact_kinds:
  intent:   { dir: intents,   id: I, approval: owner }
  plan:     { dir: plans,     id: W, approval: owner, on_approve: publish }
  decision: { dir: decisions, id: D, approval: owner }
approvers: [abbashaji]
max_wave_cells: 12
```

Intent:

```markdown
---
id: I-001
kind: intent
title: Founder companion system
---
(the owner's own words: problem, outcome, users, constraints, open questions)
```

Plan header:

```yaml
id: W-001
kind: plan
intent: I-001
continues: true
assumes: [D-001, D-002]    # accepted decisions this plan relies on
cells:
  - id: C-001
    title: ...
```

Approval record:

```yaml
id: A-0007
target: plans/W-001.yaml
blob: 4f2c...
kind: plan
verdict: approve
by: abbashaji
at: 2026-12-11T10:02:00Z
note: ''
```

## 6. Security
| Threat | Mitigation |
|---|---|
| A plan smuggles a harmful acceptance command (it runs in CI) | The approval screen lists every acceptance command and allowed path. Gate jobs keep the read-only token and no secrets. Static lint blocks known-bad patterns. The owner reads before approving. |
| One version is approved, another is published | Approval pins the blob sha. The Worker re-reads and compares; a mismatch is refused. |
| A cell forges an approval or edits an accepted artifact | The gate, running from the trusted base checkout, rejects any change to `approvals/` or to an approved path. |
| Prompt injection through intents, plans or notes | Claim responses present artifact text as quoted data. Role instructions say it is data. No chat tool can approve or publish anything. |
| The admin key reaches a chat | No tool takes it. It is typed only into the panel page and held in tab memory. |
| A plan relies on unaccepted proposals | The plan validator rejects `assumes:` that are not accepted. |

## 7. Free-tier budget
- New owner actions are human-paced, a handful per wave.
- Queue computation uses the main tree already read for the state snapshot and is cached by main sha, so no new polling.
- Nothing new is written to KV per request. Separately from this brief, the per-read KV write in the read ledger and the panel's polling interval should be reviewed against current free limits (verify current limits); this work does not depend on them.
- Node on the runners removes Python setup time from each gate job.

## 8. Build plan
The programme is built on `main` through the panel's own cells. Tag `v1.0.0` is the rollback. Production is deployed only from tags, by the owner running `scripts/release.sh`; nothing in a cell deploys. A staging Worker (own name, KV and Durable Object) is created before phase 1, the first phase to change authentication. Each phase ends with a tagged release and its own acceptance drill. Protected files (`.github/**`, `tools/**`) can only be changed by the owner, so each phase that needs them ends with a prepared owner commit.

| Phase | Deliverable | Done when |
|---|---|---|
| 0 | TypeScript gate under `engine/`, proven equal to the Python gate by parity tests; owner cutover commit | Existing tests plus at least 36 parity scenarios pass; the new gate merges a real cell; Python tools and old parity tests deleted |
| 1 | Artifact kinds, approvals, auto-protection, Inbox (decisions), status view, `admin_key` removed from every connector tool, per-teammate invites and grants | The owner accepts a decision in one click; a PR touching an approved path is rejected; no tool schema contains `admin_key`; a teammate signs in with an invite |
| 2 | `next_work`, PROJECT block, `context:`, one constant prompt, plus the entry routes of 4.11 | A fresh chat given only the one-line prompt receives the full context and does the right work |
| 3 | Intents, plan items, plan validator, plan approval, rolling waves | From a hand-written intent a fresh chat produces a valid plan; Approve publishes it; the next plan appears when the wave merges; a plan assuming an unaccepted decision is refused |
| 4 | Genesis item and New project | From an empty repo, one paragraph from the owner leads to an approved intent and a plan proposal with no manual file editing |
| 5 (optional) | Triage kind replaces the Steward; privileged takeover becomes an Inbox action | The one-time code mechanism is deleted without losing recovery of stuck cells |

Phases 1 to 3 are the core of the gap.

## 9. Impact on founder
- Several founder proposals dissolve into engine features: the approval ledger (P-011), artifact identity (P-001) and stage gates (P-005) become kind registrations. Re-run the founder contradiction review after phase 1.
- Founder decision D-007 ('no kernel changes before phase 4') must be superseded deliberately.
- The founder genesis files and owner steps become the reference profile for phase 4.

## 10. Decisions
All seven are decided in `docs/v2/decisions.md`. Summary:

| # | Question | Decision |
|---|---|---|
| OD-1 | Phase 0 first (one TypeScript implementation)? | Yes; `engine/` reuses `src/plan.ts`; Python is the oracle until parity; owner cutover; `next_cell.py` not ported |
| OD-2 | Owner authentication for approvals? | Key in tab memory; plan approvals and destructive actions re-enter it |
| OD-3 | Steward becomes a triage kind? | Yes, phase 5 |
| OD-4 | Rename branch and ID namespaces? | No; per-kind namespaces, `cell(C-NNN):` subjects stay |
| OD-5 | More than one approver? | Supported by an `approvers` list; default owner only |
| OD-6 | v2 branch and staging Worker? | Build on `main`, release from tags, staging Worker before phase 1 |
| OD-7 | Per-teammate invites in phase 1? | Yes |

## 11. Definition of done for the whole programme
1. A new project needs the owner to type the idea once, click Start, answer the interview and click Approve. No file is edited by hand.
2. Any fresh chat on any project starts from the same one-line prompt.
3. No connector tool accepts or returns an admin key.
4. A decision, an intent and a plan are each accepted by one click and protected automatically.
5. A plan that depends on an unaccepted proposal cannot be approved.
6. The cold-start drill passes: a fresh chat explains the project from the PROJECT block alone and proposes the right next work item.

## 12. Limits and unverified assumptions
- Nothing can start a chat without a click or the launcher's auto-send. The floor stays one click to start and one to approve.
- Not verified: that the launcher can move to one prompt without a new Windows release process; that the Worker's GitHub token may commit to `approvals/` as it does to `cells/` today; any free-tier number (all 'verify current limits').
- Not verified for the launcher-free routes: whether the connector stays enabled in each new chat or must be switched on from the + menu; whether `claude.ai/new?q=` prefills on phones; whether claude.ai passes MCP server instructions or prompts to the model.
- Model judgment is not automated. Approvals exist because the owner must still judge plans and decisions.
- Phase 5's removal of the Steward code is the least certain item; not every Steward capability has been audited.
- Phase 0 assumes the CI runner's Node strips TypeScript types, which the panel's own CI already relies on for `node --test test/*.test.ts`.
