import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiError } from "../src/api.ts";
import { handlePanelAction } from "../src/panel/actions.ts";
import { makeSession } from "../src/panel/auth.ts";
import { FakeGitHub } from "./fakegh.ts";

const PATH = "/panel/api/proposals/reject";

function setup() {
  const api = new FakeGitHub();
  api.commit(
    "main",
    {
      "proposals/w1/PROPOSAL.md": "# One\n",
      "proposals/w1/C-001.yaml": "id: C-001\n",
      "proposals/w1/notes/extra.md": "x\n",
      "proposals/w2/PROPOSAL.md": "# Two\n",
    },
    "add proposals",
  );
  const store = new Map<string, string>();
  const kv = {
    get: async (k: string) => store.get(k) ?? null,
    put: async (k: string, v: string) => void store.set(k, v),
    delete: async (k: string) => void store.delete(k),
  };
  const env = { ADMIN_TOKEN: "adm", PANEL_TOKEN: "pan", DEFAULT_REPO: "o/r", GITHUB_TOKEN: "t", OAUTH_KV: kv } as any;
  const opts = { mainBranch: "main", historyPages: 3, now: () => api.clock, sleep: async () => {}, uuid: () => "u" };
  const call = async (body: Record<string, unknown> = {}) => {
    const sha = (await api.proposalsTree("o/r", "main"))?.waveShas.w1 ?? "0".repeat(40);
    const req = new Request(`https://x${PATH}`, {
      method: "POST",
      headers: { cookie: `bp_panel=${await makeSession(env)}` },
      body: JSON.stringify({ repo: "o/r", wave: "w1", tree_sha: sha, admin_key: "adm", ...body }),
    });
    const res = (await handlePanelAction(req, env, {} as any, PATH, { api, opts }))!;
    return { status: res.status, body: (await res.json()) as any };
  };
  return { api, call };
}

test("rejecting deletes every file of the wave in one commit", async () => {
  const { api, call } = setup();
  const res = await call();
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { ok: true });
  for (const p of ["PROPOSAL.md", "C-001.yaml", "notes/extra.md"]) assert.equal(api.file("main", `proposals/w1/${p}`), undefined);
  assert.equal(api.file("main", "proposals/w2/PROPOSAL.md"), "# Two\n");
  assert.equal(api.callCount("commitFiles"), 1);
});

test("wrong admin key is 403 and writes nothing", async () => {
  const { api, call } = setup();
  assert.equal((await call({ admin_key: "no" })).status, 403);
  assert.equal(api.callCount("commitFiles"), 0);
});

test("bad input is 400", async () => {
  const { call } = setup();
  assert.equal((await call({ wave: "../cells" })).status, 400);
  assert.equal((await call({ tree_sha: "abc" })).status, 400);
});

test("absent wave is 404, changed tree is 409", async () => {
  const { api, call } = setup();
  const absent = await call({ wave: "nope" });
  assert.equal(absent.status, 404);
  assert.equal(typeof absent.body.error, "string");
  assert.equal((await call({ tree_sha: "a".repeat(40) })).status, 409);
  assert.equal(api.callCount("commitFiles"), 0);
});

test("a fully published proposal is 409", async () => {
  const { api, call } = setup();
  api.commit("main", { "cells/C-001.yaml": "id: C-001\n" }, "plan");
  assert.equal((await call()).status, 409);
  assert.equal(api.callCount("commitFiles"), 0);
});

test("main moving before the write is retried and keeps the other change", async () => {
  const { api, call } = setup();
  const ff = api.fastForward.bind(api);
  let moved = false;
  api.fastForward = async (repo, branch, oid) => {
    if (!moved) {
      moved = true;
      api.commit("main", { "docs/other.md": "y" }, "other");
    }
    return ff(repo, branch, oid);
  };
  assert.equal((await call()).status, 200);
  assert.equal(api.file("main", "docs/other.md"), "y");
  assert.equal(api.file("main", "proposals/w1/PROPOSAL.md"), undefined);
});

test("a GitHub failure is 502 without the GitHub text", async () => {
  const { api, call } = setup();
  api.failNext.commitFiles = new ApiError("secret github detail");
  const res = await call();
  assert.equal(res.status, 502);
  assert.deepEqual(res.body, { error: "upstream_error" });
});

test("the sixth attempt in a minute is 429", async (t) => {
  const fixed = Date.now();
  t.mock.method(Date, "now", () => fixed);
  const { call } = setup();
  for (let i = 0; i < 5; i++) assert.equal((await call({ wave: "nope" })).status, 404);
  assert.equal((await call()).status, 429);
});
