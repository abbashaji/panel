import { test } from "node:test";
import assert from "node:assert/strict";
import { PanelHub, bumpRepo, readVersion } from "../src/panel/hub.ts";

function fakeStorage() {
  const m = new Map<string, unknown>();
  return {
    get: async (k: string) => m.get(k),
    put: async (k: string, v: unknown) => {
      m.set(k, v);
    },
  };
}

/** Fake namespace: one PanelHub (with its own fake storage) per idFromName(name). */
function fakeNamespace() {
  const hubs = new Map<string, PanelHub>();
  const names: string[] = [];
  const ns = {
    idFromName: (name: string) => {
      names.push(name);
      return name;
    },
    get: (id: string) => {
      let hub = hubs.get(id);
      if (!hub) {
        hub = new PanelHub({ storage: fakeStorage() } as any);
        hubs.set(id, hub);
      }
      const h = hub;
      return { fetch: (url: string, init?: RequestInit) => h.fetch(new Request(url, init)) };
    },
  };
  return { ns: ns as any, names, hubs };
}

test("bump twice gives 1 then 2 and readVersion returns the counter", async () => {
  const { ns } = fakeNamespace();
  const env = { PANEL_HUB: ns } as any;
  assert.deepEqual((await readVersion(env, "a/b"))?.v, 0);
  await bumpRepo(env, "a/b");
  assert.equal((await readVersion(env, "a/b"))?.v, 1);
  await bumpRepo(env, "a/b");
  const r = await readVersion(env, "a/b");
  assert.equal(r?.v, 2);
  assert.ok(typeof r?.at === "string" && r.at.length > 0);
});

test("PanelHub /bump answers {v, at}, unknown path is 404", async () => {
  const hub = new PanelHub({ storage: fakeStorage() } as any);
  const a = (await (await hub.fetch(new Request("https://x/bump", { method: "POST" }))).json()) as any;
  const b = (await (await hub.fetch(new Request("https://x/bump", { method: "POST" }))).json()) as any;
  assert.equal(a.v, 1);
  assert.equal(b.v, 2);
  assert.ok(a.at);
  assert.equal((await hub.fetch(new Request("https://x/nope"))).status, 404);
});

test("a throwing stub never makes bumpRepo throw; readVersion gives null", async () => {
  const ns = {
    idFromName: (n: string) => n,
    get: () => ({
      fetch: async () => {
        throw new Error("boom");
      },
    }),
  };
  const env = { PANEL_HUB: ns } as any;
  await assert.doesNotReject(bumpRepo(env, "a/b"));
  assert.equal(await readVersion(env, "a/b"), null);
});

test("a slow stub never makes bumpRepo wait longer than the timeout", async () => {
  const ns = {
    idFromName: (n: string) => n,
    get: () => ({ fetch: () => new Promise<Response>((r) => setTimeout(() => r(new Response("{}")), 2000)) }),
  };
  const env = { PANEL_HUB: ns } as any;
  const t0 = Date.now();
  await bumpRepo(env, "a/b", 100);
  const ms = Date.now() - t0;
  assert.ok(ms < 700, `waited ${ms} ms`);
  const t1 = Date.now();
  assert.equal(await readVersion(env, "a/b", 100), null);
  assert.ok(Date.now() - t1 < 700);
});

test("no binding: bumpRepo does nothing, readVersion gives null, no error", async () => {
  await assert.doesNotReject(bumpRepo({} as any, "a/b"));
  assert.equal(await readVersion({} as any, "a/b"), null);
});

test("repo names differing only in case share one counter", async () => {
  const { ns, names, hubs } = fakeNamespace();
  const env = { PANEL_HUB: ns } as any;
  await bumpRepo(env, "Owner/Repo");
  await bumpRepo(env, "owner/REPO");
  assert.equal((await readVersion(env, "OWNER/repo"))?.v, 2);
  assert.equal(hubs.size, 1);
  assert.ok(names.every((n) => n === "owner/repo"));
});
