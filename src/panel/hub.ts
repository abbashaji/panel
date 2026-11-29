// hub.ts: one Durable Object per repo holding a strongly consistent change counter.
// Every Worker write calls bumpRepo; the panel polls readVersion (cheap) and refetches state only when v moves.
// KV cannot do this (cross-location writes can take up to a minute to show). Without the PANEL_HUB binding
// both helpers do nothing and return null, so the panel falls back to plain polling.
import type { PanelEnv } from "./types.ts";

export interface HubVersion {
  v: number;
  at: string;
}

type HubEnv = Pick<PanelEnv, "PANEL_HUB">;

const KEY = "state";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

export class PanelHub {
  ctx: DurableObjectState;

  constructor(ctx: DurableObjectState, _env?: unknown) {
    this.ctx = ctx;
  }

  async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (request.method === "POST" && path === "/bump") {
      const cur = (await this.ctx.storage.get<HubVersion>(KEY)) ?? { v: 0, at: "" };
      const next: HubVersion = { v: cur.v + 1, at: new Date().toISOString() };
      await this.ctx.storage.put(KEY, next);
      return json(next);
    }
    if (request.method === "GET" && path === "/version") {
      const cur = (await this.ctx.storage.get<HubVersion>(KEY)) ?? { v: 0, at: "" };
      return json(cur);
    }
    return json({ error: "not found" }, 404);
  }
}

function stubFor(env: HubEnv, repo: string) {
  const ns = env.PANEL_HUB;
  if (!ns) return null;
  return ns.get(ns.idFromName(repo.toLowerCase()));
}

/** Run fn but give up after timeoutMs; the loser's rejection is swallowed. */
async function withTimeout<T>(fn: () => Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const work = fn();
  work.catch(() => {});
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("hub timeout")), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** Say 'something changed' for repo. Never throws, never waits longer than timeoutMs. No binding = no-op. */
export async function bumpRepo(env: HubEnv, repo: string, timeoutMs = 800): Promise<void> {
  try {
    const stub = stubFor(env, repo);
    if (!stub) return;
    await withTimeout(async () => {
      const res = await stub.fetch("https://panel-hub/bump", { method: "POST" });
      await res.text();
    }, timeoutMs);
  } catch {
    // best effort: the panel still catches up by polling
  }
}

/** Current counter for repo, or null when the binding is missing or the call fails. */
export async function readVersion(env: HubEnv, repo: string, timeoutMs = 1500): Promise<HubVersion | null> {
  try {
    const stub = stubFor(env, repo);
    if (!stub) return null;
    return await withTimeout(async () => {
      const res = await stub.fetch("https://panel-hub/version");
      if (!res.ok) return null;
      const data = (await res.json()) as Partial<HubVersion> | null;
      if (!data || typeof data.v !== "number") return null;
      return { v: data.v, at: typeof data.at === "string" ? data.at : "" };
    }, timeoutMs);
  } catch {
    return null;
  }
}
