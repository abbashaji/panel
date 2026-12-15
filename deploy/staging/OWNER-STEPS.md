# Staging Worker: owner steps

You (the owner) do these steps yourself. A cell never deploys and never holds a secret, and no key, token or secret value is ever written to the repository. The only thing you paste into a file is the KV namespace id, which is not a secret.

The staging Worker is `blueprint-mcp-staging`. It has its own KV namespace and its own Durable Object (`PanelHub`, migration tag `staging-v1`). Production (`blueprint-mcp`, configured by the root `wrangler.toml`) is not touched by any of this. Production still deploys only from tags with `bash scripts/release.sh`.

## 1. Log in and build the panel

```bash
npx wrangler login
npm ci
npm --prefix web ci
npm --prefix web run build
```

The staging config serves `web/dist`, so the build must exist before you deploy.

## 2. Create the staging KV namespace

```bash
npx wrangler kv namespace create OAUTH_KV_STAGING
```

The title `OAUTH_KV_STAGING` only names the namespace. The binding inside the Worker stays `OAUTH_KV`. Wrangler prints the new namespace id.

## 3. Paste the id

Open `deploy/staging/wrangler.staging.jsonc` and replace the text `REPLACE_WITH_STAGING_KV_ID` with the id from step 2. Do not use the production id from `wrangler.toml`: staging must not share state with production. You may commit the file with the id in it.

## 4. Set the secrets (names only here; you type the values)

Required:

- `GITHUB_TOKEN`
- `ADMIN_TOKEN`
- `MCP_AUTH_TOKEN`
- `PANEL_TOKEN`

Optional (set only if you test those features on staging):

- `EXT_TOKEN` (browser extension; unset means every `/ext/*` path answers 404)
- `GITHUB_WEBHOOK_SECRET` (named in the Steward's notes for this cell, not in `wrangler.toml`; set it only if the code you deploy reads it)

For each name:

```bash
npx wrangler secret put <NAME> --config deploy/staging/wrangler.staging.jsonc
```

Wrangler prompts for the value. Prefer staging-only values for `ADMIN_TOKEN`, `MCP_AUTH_TOKEN` and `PANEL_TOKEN`, so a staging credential never works on production. If wrangler asks whether to create the Worker first, answer yes.

## 5. Deploy

```bash
bash scripts/deploy-staging.sh
```

The script refuses to run if the configured name is `blueprint-mcp` or if the KV id is still the placeholder. It deploys from your current checkout (staging may deploy from `main`). Wrangler prints the Worker URL, `https://blueprint-mcp-staging.<your-subdomain>.workers.dev`.

## 6. Check that it answers

```bash
curl -i https://blueprint-mcp-staging.<your-subdomain>.workers.dev/panel/
```

Expect an HTTP 200 with the panel's HTML page. Then open that same URL in a browser and log in with the staging `PANEL_TOKEN`. If it does not answer, watch the logs while you retry:

```bash
npx wrangler tail --config deploy/staging/wrangler.staging.jsonc
```

## Redeploying

Repeat step 1's build commands if the panel changed, then `bash scripts/deploy-staging.sh`. Steps 2 to 4 are one-time.
