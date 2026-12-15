# Panel API, wave B

The routes and state fields that connect the pure modules `approvals.ts`, `artifacts.ts`, `owner_actions.ts`, `status_view.ts`, `gate_pending.ts` and `invites.ts` to the Worker (cell C-147). Code: `src/panel/owner_routes.ts`, `src/panel/owner_wiring.ts`, `src/panel/owner_view.ts`; the router calls the routes before `handlePanelAction`.

## Rules shared by every owner route

- Method POST, JSON body of at most 4096 bytes, panel cookie required (`401 {error: "unauthorized"}`).
- The key is `admin_key` in the body only, compared timing-safe to `ADMIN_TOKEN`. It is never stored, logged or echoed (the tool routes also strip it from the text they return). A missing or wrong key is `403 {error: "forbidden"}` whatever else the body holds; without `ADMIN_TOKEN` the routes fail closed.
- `repo` (owner/name) is required except for `/panel/api/invites`, and is checked against the allow-list (`400 {error: "bad_repo"}`).
- Errors from GitHub are never passed on: `502 {error: "upstream_error"}`.
- Every success clears the state cache and nudges the change hub, so the panel refreshes.

## Which action re-enters the key (decision OD-2)

The panel holds the key in the memory of the browser tab for the low-risk actions and asks for it again, every time, for the others. The server cannot tell the difference: every route below checks the key on every call. The column says what the panel must do.

| Route | Key in the panel |
|---|---|
| `POST /panel/api/approvals` (intents, decisions, other registered kinds) | held in tab memory |
| `POST /panel/api/invites` with `action: "list"` | held in tab memory |
| `POST /panel/api/proposals/publish` (approves a plan) | re-entered every time |
| `POST /panel/api/publish-plan` | re-entered every time |
| `POST /panel/api/takeover` (also `force`) | re-entered every time |
| `POST /panel/api/init-blueprint` | re-entered every time |
| `POST /panel/api/gate/promote` (new gate code reaches CI) | re-entered every time |
| `POST /panel/api/invites` with `action: "create"` or `"revoke"` (grants or removes access) | re-entered every time |

The last two rows are not named by OD-2 itself; they follow its rule that plans and other destructive or authority-granting actions re-enter the key.

## State fields

`GET /panel/api/state` gains two optional fields. Absent fields are omitted, as for `proposals`.

```
inbox?: {
  artifacts?: { [kind]: [{ path, blob, id, title? }] },   // no accepting approval on this blob; kinds with none are left out
  decisions_in_force?: [{ id, rule }],
  pending_gate?: { tag_sha, main_sha, changed_files, ahead }
}
status?: StatusView                                       // src/status_view.ts: cells, proposals, artifacts, decisions, pending_gate
```

`inbox` is absent when nothing waits for the owner. `status` is absent when git could not be read for it. Both are computed from git on main (tree, `approvals/`, the gate tag); nothing is stored. `blob` is the version the owner approves, and is sent back unchanged to `/panel/api/approvals`. `pending_gate` appears only when gate files (`engine/`, `src/plan.ts`, `package.json`, `package-lock.json`) changed on main since the tag `gate`.

## Routes

### POST /panel/api/approvals

Body `{repo, target, blob, verdict, note?, admin_key}`. `verdict` is `approve`, `reject` or `change`. The record is written by `approveArtifact` as `approvals/A-NNNN.yaml` in one commit on main, by `owner`.

Answer 200: `{ok: true, approval, path, commit}`. Refusals: `{ok: false, code, message}` with status 400 `bad_request`, 404 `not_found`, 403 `not_approver`, 409 `blob_mismatch` (the file changed since it was reviewed) or `commit_refused` (main moved during the write), 422 for `bad_config`, `unregistered_kind`, `use_publish` (plans and kinds with a side effect are approved by publishing, not here), `invalid_artifact`, `invalid_approval`.

### POST /panel/api/gate/promote

Body `{repo, main_sha, admin_key}`. Moves the git tag `gate` to `main_sha` only if main is still at that sha, the same way `tree_sha` pins a proposal.

Answer 200: `{ok: true, tag, sha}`. Refusals, status 400 `bad_request` and 409 otherwise: `{ok: false, code, message}` with `code` `nothing_pending`, `main_moved` (plus `main_sha`: review the new changes first) or `refused` (the token may not move tags; plus `instructions`, the two git commands for the owner to run).

### POST /panel/api/invites

Body `{action, admin_key, ...}`; no `repo`.

- `create`: `name`, `repos` (list of owner/name), `expires_days?` (default 7). Answer `{ok: true, token, name, repos, expires_days}`. The token is in this answer only; only its hash is stored.
- `list`: answer `{ok: true, invites: [{id, name, repos, state, expiresAt}]}`; `state` is `open`, `redeemed`, `revoked` or `expired`. Never a token.
- `revoke`: `id` from the list (64 hex characters). Answer `{ok: true}`, or 404 `{ok: false, error: "not_open"}`.

Invalid names (including `owner`), repos or expiry are `400 {error: "invalid invite ..."}`.

### POST /panel/api/publish-plan, /takeover, /init-blueprint

The owner routes for the actions that the connector tools `publish_plan`, `takeover` and `init_blueprint` reach with `admin_key`. They call the same handlers (`toolHandlers`) and change no connector tool.

| Route | Body | Notes |
|---|---|---|
| `/panel/api/publish-plan` | `{repo, cells: [{id, yaml}], message?, admin_key}` | `400 bad_cells` unless `cells` is a list |
| `/panel/api/takeover` | `{repo, cell_id, force?, handoff?, clear_feedback?, admin_key}` | `400 bad_cell_id` unless `C-NNN` |
| `/panel/api/init-blueprint` | `{repo, upgrade?, admin_key}` | |

Answer 200: `{ok, result}`. `result` is the text of the handler (at most 2000 characters). `ok` is true when it starts with `OK` (publish-plan), `RELEASED`, `RESUME` or `CLEARED` (takeover), `OK` or `ALREADY_INITIALIZED` (init-blueprint).

The Steward code path is not touched (decision OD-3). The existing routes (`/release`, `/clear-feedback`, `/steward-code`, `/steward-release`, `/proposals/publish`) are unchanged.

## Connector sign-in

The `/authorize` page has a second field, the invite code. The owner enters the server password as before and gets the grant `{name: "owner", repos: ["*"]}`. A teammate leaves the password empty and enters an invite: it is redeemed once (`redeemInvite`) and the grant carries the `name` and `repos` stored with it, with `userId` set to the name. A wrong password is never rescued by an invite; an unknown, used, revoked or expired invite answers 401.
