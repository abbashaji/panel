// auth.ts: defaultHandler for @cloudflare/workers-oauth-provider. /health, the owner-consent /authorize page
// (password = MCP_AUTH_TOKEN or an invite), /ext/* (ext.ts) and the public start link /go/* (go.ts).
import { extFetch } from "./ext.ts";
import { goFetch } from "./go.ts";
import { createInvites, type InviteStore } from "./invites.ts";
import type { Env } from "./index.ts";

/** What a connector grant carries: who it is and which repositories (owner/name) it may work on. "*" = all. */
export type Grant = { name: string; repos: string[] };

export const OWNER_GRANT: Grant = { name: "owner", repos: ["*"] };

/** Grants issued before invites existed have empty props and are the owner. Anything else must be well formed. */
export function grantOf(grant: unknown): Grant | null {
  if (typeof grant !== "object" || grant === null || Array.isArray(grant)) return null;
  if (Object.keys(grant).length === 0) return OWNER_GRANT;
  const { name, repos } = grant as Record<string, unknown>;
  if (typeof name !== "string" || !name || !Array.isArray(repos) || !repos.every((r) => typeof r === "string")) return null;
  return { name, repos: repos as string[] };
}

export function identityOf(grant: unknown): string {
  const g = grantOf(grant);
  if (!g) throw new Error("malformed grant");
  return g.name;
}

export function canWork(grant: unknown, repo: string): boolean {
  const g = grantOf(grant);
  if (!g || !repo) return false;
  return g.repos.some((r) => (r === "*" && g.name === OWNER_GRANT.name) || (r !== "*" && r.toLowerCase() === repo.toLowerCase()));
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function page(body: string, status = 200): Response {
  return new Response(
    `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>blueprint-mcp</title>
<style>body{font:15px/1.5 -apple-system,Segoe UI,sans-serif;max-width:420px;margin:80px auto;padding:0 20px;color:#1a1a1a}
input{width:100%;padding:10px;font-size:15px;box-sizing:border-box;border:1px solid #ccc;border-radius:6px;margin:12px 0}
button{width:100%;padding:10px;font-size:15px;background:#1a1a1a;color:#fff;border:none;border-radius:6px;cursor:pointer}.err{color:#b00020}.meta{color:#666;font-size:13px}</style>
</head><body>${body}</body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Frame-Options": "DENY" } },
  );
}

/** Constant-time string comparison (hash both sides so lengths do not leak). */
export async function safeEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([crypto.subtle.digest("SHA-256", enc.encode(a)), crypto.subtle.digest("SHA-256", enc.encode(b))]);
  const x = new Uint8Array(ha);
  const y = new Uint8Array(hb);
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}

const form = (req: string, err = "") => `
  <h1>Authorize</h1>${err}
  <form method="POST" action="/authorize">
    <input type="hidden" name="oauth_req" value="${esc(req)}">
    <input type="password" name="password" placeholder="Server password (owner)" autofocus>
    <input type="text" name="invite" placeholder="Invite code (teammates)" autocomplete="off">
    <button type="submit">Approve</button>
  </form>`;

export const AuthHandler = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/ext/")) return extFetch(request, env);
    if (url.pathname.startsWith("/go/")) return goFetch(request);
    if (url.pathname === "/" || url.pathname === "/health") return new Response("blueprint-mcp: ok\n");

    if (url.pathname === "/authorize" && request.method === "GET") {
      if (!env.MCP_AUTH_TOKEN) return new Response("MCP_AUTH_TOKEN is not set (wrangler secret put MCP_AUTH_TOKEN)", { status: 500 });
      const info = await env.OAUTH_PROVIDER.parseAuthRequest(request);
      const client = await env.OAUTH_PROVIDER.lookupClient(info.clientId);
      return page(`<h1>Authorize ${esc(client?.clientName || info.clientId)}</h1>
        <p class="meta">Grants access to the Blueprint cell tools of ${esc(env.DEFAULT_REPO ?? "your repository")}.</p>${form(JSON.stringify(info)).replace("<h1>Authorize</h1>", "")}`);
    }

    if (url.pathname === "/authorize" && request.method === "POST") {
      const f = await request.formData();
      const password = String(f.get("password") || "");
      const raw = String(f.get("oauth_req") || "");
      let info;
      try {
        info = JSON.parse(raw);
      } catch {
        return page(`<h1>Bad request</h1><p class="err">Malformed authorization request.</p>`, 400);
      }
      const invite = String(f.get("invite") || "").trim();
      let grant: Grant = OWNER_GRANT;
      if (password || !invite) {
        // The owner path, as before.
        if (!env.MCP_AUTH_TOKEN || !(await safeEqual(password, env.MCP_AUTH_TOKEN))) {
          return page(form(raw, `<p class="err">Incorrect password.</p>`), 401);
        }
      } else {
        // A teammate: the invite is redeemed once and the grant carries the name and repos stored with it (OD-7).
        try {
          grant = await createInvites(env.OAUTH_KV as unknown as InviteStore).redeemInvite(invite);
        } catch {
          return page(form(raw, `<p class="err">That invite is not valid.</p>`), 401);
        }
      }
      const { redirectTo } = await env.OAUTH_PROVIDER.completeAuthorization({
        request: info,
        userId: grant.name,
        metadata: { label: "blueprint-mcp" },
        scope: info.scope,
        props: { name: grant.name, repos: [...grant.repos] },
      });
      return Response.redirect(redirectTo, 302);
    }
    return new Response("Not found", { status: 404 });
  },
};
