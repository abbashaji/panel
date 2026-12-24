// Routes /panel/*: GitHub webhook, login, authenticated JSON API, static SPA. Returns null for every path outside /panel.
import { resolveRepo } from "../engine.ts";
import { handlePanelAction } from "./actions.ts";
import { handleOwnerRoute, type OwnerDeps } from "./owner_routes.ts";
import { handleLogin, json, readBounded, requirePanelAuth } from "./auth.ts";
import { buildInfo } from "./build_info.ts";
import { readVersion } from "./hub.ts";
import { listProjects } from "./projects.ts";
import { releaseStatus } from "./release_status.ts";
import { buildPanelState, isRateLimit, retryAfterSeconds, type PanelDeps } from "./state.ts";
import type { PanelEnv } from "./types.ts";
import { handleWebhook } from "./webhook.ts";

async function serveAsset(req: Request, env: PanelEnv): Promise<Response> {
  if (!env.ASSETS) return json(503, { error: "assets_not_configured" });
  if (req.method !== "GET" && req.method !== "HEAD") return json(405, { error: "method_not_allowed" }, { allow: "GET, HEAD" });
  const url = new URL(req.url);
  if (url.pathname === "/panel") return Response.redirect(`${url.origin}/panel/${url.search}`, 302);
  // The SPA is built flat into web/dist, so /panel/x is the asset /x. Unknown paths without a file extension get the SPA shell.
  const rel = url.pathname.slice("/panel".length) || "/";
  let res = await env.ASSETS.fetch(new Request(new URL(rel + url.search, url.origin), req));
  if (res.status === 404 && !/\.[A-Za-z0-9]+$/.test(rel)) res = await env.ASSETS.fetch(new Request(new URL("/", url.origin), req));
  return res;
}

export async function handlePanelRequest(req: Request, env: PanelEnv, ctx: ExecutionContext, deps: PanelDeps = {}): Promise<Response | null> {
  const url = new URL(req.url);
  const path = url.pathname;
  if (path !== "/panel" && !path.startsWith("/panel/")) return null;
  // Outside /panel/api: no cookie, the webhook proves itself with its signature.
  if (path === "/panel/webhook" && req.method === "POST") return handleWebhook(req, env);
  if (path !== "/panel/api" && !path.startsWith("/panel/api/")) return serveAsset(req, env);

  let r = req;
  if (req.method !== "GET" && req.method !== "HEAD") {
    const body = await readBounded(req);
    if (body === null) return json(413, { error: "body_too_large" });
    r = new Request(req.url, { method: req.method, headers: req.headers, body });
  }
  if (path === "/panel/api/login") return handleLogin(r, env);

  const denied = await requirePanelAuth(r, env);
  if (denied) return denied;

  if (path === "/panel/api/version") {
    if (r.method !== "GET") return json(405, { error: "method_not_allowed" }, { allow: "GET" });
    const resolved = resolveRepo(env, url.searchParams.get("repo") ?? undefined);
    if ("error" in resolved) return json(resolved.error.startsWith("REPO_NOT_ALLOWED") ? 403 : 400, { error: resolved.error.slice(0, 200) });
    // No GitHub call. v null = no hub, keep polling. json() sets Cache-Control: no-store.
    return json(200, (await readVersion(env, resolved.repo)) ?? { v: null, at: null });
  }

  if (path === "/panel/api/build") {
    if (r.method !== "GET") return json(405, { error: "method_not_allowed" }, { allow: "GET" });
    // No GitHub call: only the vars set at deploy time.
    return json(200, buildInfo(env));
  }

  if (path === "/panel/api/release-status") {
    if (r.method !== "GET") return json(405, { error: "method_not_allowed" }, { allow: "GET" });
    return json(200, await releaseStatus(env, deps.api));
  }

  if (path === "/panel/api/projects") {
    if (r.method !== "GET") return json(405, { error: "method_not_allowed" }, { allow: "GET" });
    return json(200, await listProjects(env, deps.api));
  }

  if (path === "/panel/api/state") {
    if (r.method !== "GET") return json(405, { error: "method_not_allowed" }, { allow: "GET" });
    const resolved = resolveRepo(env, url.searchParams.get("repo") ?? undefined);
    if ("error" in resolved) return json(resolved.error.startsWith("REPO_NOT_ALLOWED") ? 403 : 400, { error: resolved.error.slice(0, 200) });
    try {
      return json(200, await buildPanelState(env, resolved.repo, deps));
    } catch (e) {
      if (isRateLimit(e)) {
        const retry = retryAfterSeconds(e);
        return json(503, { error: "RATE_LIMITED", retry_after: retry }, { "retry-after": String(retry) });
      }
      return json(502, { error: String((e as Error)?.message ?? e).slice(0, 200) });
    }
  }

  const owner = await handleOwnerRoute(r, env, path, deps as unknown as OwnerDeps);
  if (owner) return owner;

  const res = await handlePanelAction(r, env, ctx, path, { api: deps.api, opts: deps.opts });
  return res ?? json(404, { error: "not_found" });
}
