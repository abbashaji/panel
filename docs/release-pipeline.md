# Release pipeline

- **Staging** deploys by itself when `main-health` passes on `main`, every cell is merged or superseded, and code changed
  since the last staging deploy. `main-health` runs after every push and, started by the gate, after every merged cell.
  For an urgent fix, or to retry, run `deploy-staging` by hand.
- **Production**: Actions, then `release`, then **Run workflow**, and type the new version (for example `v1.8.0`).
  It takes the commit of the newest successful staging run, tests it, deploys, checks it and then creates the tag.
- If the check fails after a production deploy, the workflow runs `wrangler rollback`. A release that adds a
  Durable Object migration may not roll back; check the run and fix forward.

## One-time setup

1. In Cloudflare, create an API token from the **Edit Cloudflare Workers** template, limited to your account. Note the account ID.
2. In GitHub, Settings, then Environments, create `staging` and `production`. Limit both to the `main` branch.
3. In each environment add:
   - secret `CLOUDFLARE_API_TOKEN`
   - secret `CLOUDFLARE_ACCOUNT_ID`
   - secret `PANEL_PASSWORD` (the panel login password of that server)
   - variable `WORKER_URL` (that server's address, without `/panel`)

The deploy logic is in `.github/`, which cells cannot edit. The build jobs run repository code and get no secrets.
The deploy job still installs the packages in `package.json`, so review changes to it.

## Fallback

`bash scripts/release.sh` and `bash scripts/deploy-staging.sh` keep working.
