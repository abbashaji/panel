# Owner steps: register phase 1 and release v1.1.0 (C-156)

You (the owner) do these steps yourself, in this order. A cell cannot edit `blueprint.yaml` or `docs/decisions.md`, cannot move a tag, cannot deploy and never holds a secret. No key, token or secret value is ever typed into a chat or written to the repository: type values only into your own terminal or into the panel page.

Background: `docs/v2/phase0-report.md` (how the tag `gate` works), `docs/v2/owner-steps-gate-protection.md` (the promote commands), `deploy/staging/OWNER-STEPS.md` (the staging Worker) and `docs/v2/decisions.md` (OD-5, OD-6, OD-7, OD-8).

Before you start: the phase 1 cells C-152 to C-155 must be merged on the default branch.

## 1. Move the tag `gate` first

The gate runs the engine from the tag `gate`. Until you move it, the gate does not know the new `artifact_kinds` and `approvers` keys, and a `blueprint.yaml` that has them could fail every cell PR. So this step comes before step 2.

```bash
git fetch origin --tags --force
git diff gate..origin/main -- engine src/plan.ts src/artifacts.ts src/approvals.ts package.json package-lock.json
```

Read the diff. `src/artifacts.ts` (kinds, front matter, validators) and `src/approvals.ts` (approval records) are now imported by the gate, so they belong in every review, together with `engine/`, `src/plan.ts` and the package files. When you accept it:

```bash
git tag -f gate <sha>
git push -f origin gate
```

`<sha>` is the commit of `main` you just reviewed. Do not use a newer one.

## 2. Add the `artifact_kinds` and `approvers` block to `blueprint.yaml`

Commit this to the default branch yourself (the file is protected, so no cell can do it). Add the keys at the top level. If `blueprint.yaml` already has one of them, edit it instead of repeating it: a repeated key is invalid YAML.

```yaml
artifact_kinds:
  intent:   { dir: intents,   id: I, approval: owner }
  plan:     { dir: plans,     id: W, approval: owner, on_approve: publish }
  decision: { dir: decisions, id: D, approval: owner }
approvers: [owner]
```

How the code reads it (`src/artifacts.ts`):

- Each key under `artifact_kinds` is a lower-case name (`[a-z][a-z0-9_-]*`) with a mapping. `dir` is the folder, `id` is the upper-case ID prefix (so `D` gives `D-001`), `approval` must be `owner`, and `on_approve` is optional.
- `dir` may not be `approvals` or `cells`, and no two kinds may share a `dir` or an `id`. The three kinds above are also built in, so this block restates the defaults. Add a new kind here only when you need one.
- A mistake in the block is reported as an error such as `artifact_kinds.decision: invalid dir`.

How the code reads `approvers` (`src/approvals.ts`): an approval counts only if its `by` value is in the list, and an empty or missing list falls back to `["owner"]`. Every owner grant carries the single identity `owner` today (OD-7), so write `[owner]`. The design brief's example `[abbashaji]` would make every approval the panel writes (`by: owner`) count for nothing until per-teammate identity exists. Change the list only after the invites of OD-7 are in use and your grant carries your own name.

Check: open a cell PR, or run `preflight`, and confirm the gate does not report an `artifact_kinds` error.

## 3. Approve decisions D-001 to D-008 in the panel

Approving is an owner action in the panel's Inbox. The decisions are the files `decisions/D-001.md` to `decisions/D-008.md`.

1. Open the panel page that has the Inbox and log in with your `PANEL_TOKEN`. If your production panel does not have the Inbox yet, do step 6 first and approve from the staging panel, then come back here.
2. Open each decision from D-001 to D-008, read its `rule:` line and its text, and press **Approve** (or **Reject** or **Ask for change**, with a note).
3. When asked for the admin key, type it into the panel page only. It stays in that tab's memory (OD-2). Close the tab afterwards.

Each Approve writes one record into `approvals/` that pins the exact blob sha. From then on a PR that touches an approved path or the `approvals/` folder fails the gate (see `owner-steps-gate-protection.md`). To change an accepted decision, write a new decision with `supersedes:`.

## 4. Add a closing line to `docs/decisions.md`

Commit this to the default branch yourself, as the last line of the file:

```text
Closed on 2026-12-16: decisions are accepted artifacts in decisions/ (D-001 and following), approved in the panel. Nothing is added to this log after this line.
```

## 5. Rotate the exposed admin key

The admin key used during the phase 0 work was exposed in chats (see `docs/v2/phase0-report.md`). Treat it as compromised.

In your own terminal, for production (the root `wrangler.toml`):

```bash
npx wrangler secret put ADMIN_TOKEN
```

Wrangler prompts for the value. Choose a new long random value from your password manager and type or paste it at that prompt only. Do not paste it into a chat, an issue, a commit or a file. Store it in your password manager and use it only in the panel page.

If you share one value with other tools, update them too. Staging gets its own different value in step 6. After rotating, confirm the old key is refused by the panel and the new one works.

## 6. Create the staging Worker and check there

Follow `deploy/staging/OWNER-STEPS.md` exactly. In short:

```bash
npx wrangler login
npm ci
npm --prefix web ci
npm --prefix web run build
npx wrangler kv namespace create OAUTH_KV_STAGING
```

Paste the printed namespace id over `REPLACE_WITH_STAGING_KV_ID` in `deploy/staging/wrangler.staging.jsonc` (never the production id). Then set `GITHUB_TOKEN`, `ADMIN_TOKEN`, `MCP_AUTH_TOKEN` and `PANEL_TOKEN` one by one:

```bash
npx wrangler secret put <NAME> --config deploy/staging/wrangler.staging.jsonc
```

Use staging-only values, different from production, and type them only at the prompt. Then deploy and check:

```bash
bash scripts/deploy-staging.sh
curl -i https://blueprint-mcp-staging.<your-subdomain>.workers.dev/panel/
```

Expect HTTP 200 with the panel page. Log in with the staging `PANEL_TOKEN` and check the phase 1 results from `docs/v2/design-brief.md` section 8:

- The Inbox shows the decisions and you can accept one with one click.
- No connector tool schema contains `admin_key`.
- A teammate invite can be created and entered on the connector sign-in page.

If any check fails, stop here: do not release. Use `npx wrangler tail --config deploy/staging/wrangler.staging.jsonc` to see why.

## 7. Release v1.1.0

Production deploys only from a tag (OD-6). `scripts/release.sh` runs `npm ci`, the tests, the web build, a check of the secret names (`GITHUB_TOKEN`, `ADMIN_TOKEN`, `MCP_AUTH_TOKEN`, `PANEL_TOKEN`, names only) and `wrangler deploy`. It does not create the tag, so you do.

```bash
git fetch origin --tags --force
git tag v1.1.0 <sha>
git push origin v1.1.0
git checkout v1.1.0
bash scripts/release.sh
```

`<sha>` is the commit of `main` that you checked on staging in step 6. Use a clean checkout. The script ends with `Deployed. Panel path: <url>/panel/`; open that URL and log in once to confirm.

Rollback: `git checkout v1.0.0` and `bash scripts/release.sh`.

## Order at a glance

1. Move the tag `gate`.
2. Commit the `artifact_kinds` and `approvers` block.
3. Approve D-001 to D-008.
4. Add the closing line to `docs/decisions.md`.
5. Rotate the admin key.
6. Create the staging Worker and check it.
7. Tag and release v1.1.0.
