# Phase 2 drill: starting a chat without the launcher

Source: section 4.11 of `docs/v2/design-brief.md`. The owner runs this after `docs/v2/owner-steps-phase2.md`. No results are recorded here yet.

## Method
- For each route, open 20 fresh chats with the connector on and the first message `hi` or `go`. On the start link the first message is the prefilled constant prompt: press Enter. On launcher auto-send it is what the launcher sends.
- A chat counts as a success only if it claims work on its first turn (a `CLAIMED <id>` reply, visible as a claim in the panel).
- A route passes only with 19 or more successes out of 20.

## Before each chat
- There must be a ready cell the person may claim; otherwise `NONE_READY` says nothing about the route.
- One person has one active claim, and a repeat call resumes it. Finish or release the previous claim first, so that a `RESUME` of an earlier chat's claim is not counted as a new claim.

## Routes
| Route | What the person does | Setup |
|---|---|---|
| Launcher auto-send | nothing | launcher installed and switched to the constant prompt (Windows) |
| Start link | opens the `/go/<owner>/<name>` bookmark, presses Enter | none; check a phone separately |
| Project instructions | opens a new chat in the project, types `go` | paste `Call next_work and follow it.` into the project instructions once |
| Connector self-correction | opens any chat, says anything about work | none; model-dependent, backs the other routes and never replaces them |

## Results
| Route | Date | Device and model | Chats | Claimed on first turn | Pass (19 or more) | Notes |
|---|---|---|---|---|---|---|
| Launcher auto-send | | | | | | |
| Start link | | | | | | |
| Project instructions | | | | | | |
| Connector self-correction | | | | | | |
