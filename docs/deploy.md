# Deploy

## One command

Bash:

```bash
bash scripts/release.sh
```

Windows PowerShell:

```powershell
.\scripts\release.ps1
```

Both run, in order: `npm ci`, `npm test`, `npm --prefix web ci`, `npm --prefix web test`,
`npm --prefix web run build`, a secret check, then `npx wrangler deploy`. They stop at the first
failure and name the failing step. On success they print the panel path `<worker-url>/panel/`.

You must be logged in to Cloudflare first: `npx wrangler login`.

## Required secrets

Set once with `npx wrangler secret put <NAME>`. The scripts only check that the names exist
(`wrangler secret list`); they never read the values.

| Secret | Purpose |
| --- | --- |
| `GITHUB_TOKEN` | GitHub access for the cell engine |
| `ADMIN_TOKEN` | Owner key for takeover and publish_plan |
| `MCP_AUTH_TOKEN` | Auth token for the MCP connector |
| `PANEL_TOKEN` | Panel login password |

Optional: `EXT_TOKEN` (browser extension bearer token). It is not required for a release.

## Roll back

```bash
npx wrangler deployments list
npx wrangler rollback            # previous version
npx wrangler rollback <VERSION_ID>
```

## Launcher (Windows)

Build, test, publish and register `blueprint://` for the current user:

```powershell
.\launcher\build-install.ps1
```

This runs `dotnet test launcher/Core.Tests`, publishes to `launcher\out`, runs
`launcher\install.ps1 -ExePath <full path to blueprint-launcher.exe>`, prints the registered
protocol command, and runs a `--self-test` on a sample `blueprint://sync` URL if the launcher
supports that switch (otherwise it is skipped).

### Uninstall the launcher

```powershell
.\launcher\install.ps1 -Uninstall
```

or remove the registry key `HKCU\Software\Classes\blueprint` by hand:

```powershell
Remove-Item -Path 'HKCU:\Software\Classes\blueprint' -Recurse -Force
```

## Panel change hub

The panel gets "something changed" within about a second from one Durable Object per repo (`PanelHub`, `src/panel/hub.ts`) that holds a counter. The Worker bumps it on every write; open panels read it about every 2 s and refetch state only when it moved.

Deploy order:

1. Merge the change; `npx wrangler deploy` applies the `[[migrations]]` entry (tag `v1`, SQLite-backed class `PanelHub`) and the `PANEL_HUB` binding in one step. No secret and no manual resource creation are needed.
2. Optional: `GITHUB_WEBHOOK_SECRET` is only used by the GitHub webhook (below).

If the binding is missing (older deploy, or removed from `wrangler.toml`): `bumpRepo` does nothing, `readVersion` returns null, and the panel falls back to plain polling. Nothing breaks; updates just take a poll interval longer.

Cost: Durable Object requests are billed per request. One counter read every 2 s per open panel is a small volume, but be aware of it.

Not verified live: the migration, the binding name and the object round trip have not run on Cloudflare yet.

## GitHub webhook (optional)

Without it the Worker's own writes still show up at once. With it, changes made outside the Worker (such as merges done by CI) show up instantly too.

1. Choose a new random secret and store it: `npx wrangler secret put GITHUB_WEBHOOK_SECRET`. Do not reuse `PANEL_TOKEN`, `ADMIN_TOKEN`, `GITHUB_TOKEN` or `MCP_AUTH_TOKEN`.
2. In the GitHub repository open Settings > Webhooks > Add webhook:
   - Payload URL: `<worker-url>/panel/webhook`
   - Content type: `application/json`
   - Secret: the same value as `GITHUB_WEBHOOK_SECRET`
   - Events ("Let me select individual events"): pushes, pull requests, branch or tag creation, branch or tag deletion, workflow runs
3. GitHub sends a `ping`; it must show a 200 in the webhook's recent deliveries.

Without the secret the route answers 404. A bad signature gets 401, a body over 1 MB gets 413. The repository must be allowed by `DEFAULT_REPO` / `ALLOWED_REPOS`.

Not verified live: no real GitHub delivery has reached a deployed Worker yet.
