// POST /panel/webhook: optional GitHub repository webhook, so merges done by CI show up in the panel at once.
// No cookie: the request proves itself with X-Hub-Signature-256 (HMAC-SHA256 of the raw body, GITHUB_WEBHOOK_SECRET).
// It only bumps the change hub; nothing from the payload is stored, logged or echoed.
import { resolveRepo } from "../engine.ts";
import { json, timingSafeEqual } from "./auth.ts";
import { bumpRepo } from "./hub.ts";
import type { PanelEnv } from "./types.ts";

export const MAX_WEBHOOK_BODY = 1024 * 1024;
const BUMP_EVENTS = new Set(["push", "pull_request", "create", "delete", "workflow_run", "check_suite"]);

/** The raw body of at most MAX_WEBHOOK_BODY bytes, or null when it is larger (reading stops there). */
async function readRaw(req: Request): Promise<ArrayBuffer | null> {
  if (Number(req.headers.get("content-length") ?? 0) > MAX_WEBHOOK_BODY) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (req.body) {
    const reader = req.body.getReader();
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      const chunk = part.value as Uint8Array;
      size += chunk.byteLength;
      if (size > MAX_WEBHOOK_BODY) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(chunk);
    }
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out.buffer;
}

async function signatureOf(secret: string, body: ArrayBuffer): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, body));
  return `sha256=${[...sig].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export async function handleWebhook(req: Request, env: PanelEnv): Promise<Response> {
  if (!env.GITHUB_WEBHOOK_SECRET) return json(404, { error: "not_found" });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, { allow: "POST" });
  const body = await readRaw(req);
  if (body === null) return json(413, { error: "body_too_large" });
  const given = req.headers.get("x-hub-signature-256") ?? "";
  if (!(await timingSafeEqual(given, await signatureOf(env.GITHUB_WEBHOOK_SECRET, body)))) return json(401, { error: "bad_signature" });

  const event = req.headers.get("x-github-event") ?? "";
  if (event === "ping") return json(200, { ok: true });
  if (!BUMP_EVENTS.has(event)) return json(202, { ok: true, ignored: true });
  let name: unknown;
  try {
    name = JSON.parse(new TextDecoder().decode(body))?.repository?.full_name;
  } catch {
    return json(400, { error: "bad_json" });
  }
  // A missing name must not fall back to DEFAULT_REPO.
  if (typeof name === "string" && name) {
    const r = resolveRepo(env, name);
    if (!("error" in r)) await bumpRepo(env, r.repo);
  }
  return json(200, { ok: true });
}
