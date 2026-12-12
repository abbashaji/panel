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

