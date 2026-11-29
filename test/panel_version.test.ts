// GET /panel/api/version and the hub bumps after writes (MCP tools and panel actions).
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import * as engine from "../src/engine.ts";
import type { EngineOptions } from "../src/engine.ts";
import { toolHandlers } from "../src/tools.ts";
import { handlePanelAction, type ActionDeps } from "../src/panel/actions.ts";
import { makeSession } from "../src/panel/auth.ts";
import { handlePanelRequest } from "../src/panel/router.ts";
import type { PanelEnv } from "../src/panel/types.ts";
import { FakeGitHub } from "./fakegh.ts";

const here = dirname(fileURLToPath(import.meta.url));
const ctx = {} as ExecutionContext;

beforeEach(() => engine.clearPlanCache());

function fakeHub() {
  const counts = new Map<string, number>();
  const ns = {
    idFromName: (n: string) => n,
    get: (id: string) => ({
      fetch: async (url: string) => {
        if (url.endsWith("/bump")) counts.set(id, (counts.get(id) ?? 0) + 1);
        return new Response(JSON.stringify({ v: counts.get(id) ?? 0, at: "2026-01-01T00:00:00.000Z" }));
      },
    }),
  };
  return { ns, count: () => counts.get("o/r") ?? 0 };
}

const envOf = (over: Record<string, unknown> = {}): PanelEnv =>
  ({ GITHUB_TOKEN: "t", DEFAULT_REPO: "o/r", PANEL_TOKEN: "panel-pass", ADMIN_TOKEN: "owner-secret", ...over }) as unknown as PanelEnv;

function seed(): FakeGitHub {
  const fx = new FakeGitHub();
  const files: Record<string, string> = { "blueprint.yaml": readFileSync(join(here, "example/blueprint.yaml"), "utf-8") };
  for (const f of readdirSync(join(here, "example/cells"))) files[`cells/${f}`] = readFileSync(join(here, "example/cells", f), "utf-8");
  fx.commit("main", files, "plan");
  return fx;
}

function opts(fx: FakeGitHub): EngineOptions {
  let n = 0;
  return { mainBranch: "main", historyPages: 5, now: () => fx.clock, sleep: async (ms) => fx.tick(ms), uuid: () => `u${++n}` };
}

const cookieOf = async (env: PanelEnv) => `bp_panel=${await makeSession(env)}`;

async function version(env: PanelEnv, query = "?repo=o/r", cookie?: string, method = "GET"): Promise<Response> {
  const headers: Record<string, string> = cookie ? { cookie } : {};
  return (await handlePanelRequest(new Request(`https://w.test/panel/api/version${query}`, { method, headers }), env, ctx))!;
}

test("version route needs the panel cookie", async () => {
  const env = envOf({ PANEL_HUB: fakeHub().ns });
  assert.equal((await version(env)).status, 401);
  assert.equal((await version(env, "?repo=o/r", "bp_panel=1.bad")).status, 401);
});

test("version route applies the repo policy and allows only GET", async () => {
  const env = envOf({ PANEL_HUB: fakeHub().ns });
  const cookie = await cookieOf(env);
  assert.equal((await version(env, "?repo=evil/x", cookie)).status, 403);
  assert.equal((await version(env, "?repo=nonsense", cookie)).status, 400);
  assert.equal((await version(env, "?repo=o/r", cookie, "POST")).status, 405);
});

test("version route without a hub answers null and is not cached", async () => {
  const env = envOf();
  const res = await version(env, "?repo=o/r", await cookieOf(env));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.deepEqual(await res.json(), { v: null, at: null });
});

test("a write tool bumps the version; NONE_READY, CONFLICT, read tools and refused repos do not", async () => {
  const fx = seed();
  const hub = fakeHub();
  const env = envOf({ PANEL_HUB: hub.ns });
  const h = toolHandlers(env, opts(fx), () => fx);

  const claimed = await h.next_cell({});
  assert.match(claimed, /^CLAIMED /);
  assert.equal(hub.count(), 1);
  const res = await version(env, "?repo=o/r", await cookieOf(env));
  assert.equal(((await res.json()) as { v: number }).v, 1);

  const id = /^CLAIMED (C-\d+)/.exec(claimed)![1];
  const base = /base=([0-9a-f]{7})/.exec(claimed)![1];
  assert.match(await h.cell_signal({ cell_id: id, base, kind: "heartbeat" }), /^ok /);
  assert.equal(hub.count(), 2);
  assert.match(await h.cell_signal({ cell_id: id, base, kind: "heartbeat" }), /^CONFLICT/);
  assert.equal(hub.count(), 2);

  let reply = "";
  let before = hub.count();
  for (let i = 0; i < 20 && !reply.startsWith("NONE_READY"); i++) {
    before = hub.count();
    reply = await h.next_cell({});
  }
  assert.match(reply, /^NONE_READY/);
  assert.equal(hub.count(), before);

  await h.ready_cells({});
  await h.next_cell({ repo: "evil/x" });
  assert.equal(hub.count(), before);
});

test("a failing hub never changes a tool reply", async () => {
  const broken = { idFromName: (n: string) => n, get: () => ({ fetch: async () => { throw new Error("down"); } }) };
  const fx = seed();
  const out = await toolHandlers(envOf({ PANEL_HUB: broken }), opts(fx), () => fx).next_cell({});
  assert.match(out, /^CLAIMED /);
});

async function act(env: PanelEnv, name: string, body: unknown, deps: ActionDeps): Promise<Response> {
  const path = `/panel/api/${name}`;
  const req = new Request(`https://w.test${path}`, { method: "POST", headers: { cookie: await cookieOf(env) }, body: JSON.stringify(body) });
  return (await handlePanelAction(req, env, ctx, path, deps))!;
}

test("panel actions bump after success only", async () => {
  const hub = fakeHub();
  const env = envOf({ PANEL_HUB: hub.ns });
  const cellInfo = async () => null;
  const body = { repo: "o/r", cell_id: "C-000", who: "me" };

  await act(env, "reserve", body, { cellInfo, readiness: async () => ({ ready: false, detail: "running" }) });
  await act(env, "unreserve", body, { cellInfo }); // nothing reserved
  assert.equal(hub.count(), 0);
  const res = await act(env, "reserve", body, { cellInfo, readiness: async () => ({ ready: true, detail: "ready" }) });
  assert.equal(((await res.json()) as { status: string }).status, "reserved");
  assert.equal(hub.count(), 1);

  const admin = { ...body, admin_key: "owner-secret" };
  for (const name of ["release", "clear-feedback"]) {
    const start = hub.count();
    await act(env, name, admin, { cellInfo, takeover: async () => "NOT_CLAIMED C-000" });
    assert.equal(hub.count(), start);
    await act(env, name, admin, { cellInfo, takeover: async () => "RELEASED C-000" });
    assert.equal(hub.count(), start + 1);
  }
});

test("steward-code bumps; a wrong admin key does not", async () => {
  const hub = fakeHub();
  const store = new Map<string, string>();
  const kv = {
    get: async (k: string) => store.get(k) ?? null,
    put: async (k: string, v: string) => void store.set(k, v),
    delete: async (k: string) => void store.delete(k),
  };
  const env = envOf({ PANEL_HUB: hub.ns, OAUTH_KV: kv });
  assert.equal((await act(env, "steward-code", { repo: "o/r", admin_key: "wrong" }, {})).status, 403);
  assert.equal(hub.count(), 0);
  assert.equal((await act(env, "steward-code", { repo: "o/r", admin_key: "owner-secret" }, {})).status, 200);
  assert.equal(hub.count(), 1);
});
