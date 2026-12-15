import { test } from "node:test";
import assert from "node:assert/strict";
import { handlePanelAction, type ActionDeps } from "../src/panel/actions.ts";
import { COOKIE, makeSession } from "../src/panel/auth.ts";
import { engineOptions } from "../src/tools.ts";
import { KIT_FILES } from "../src/kit.ts";
import { FakeGitHub } from "./fakegh.ts";

const ctx = {} as any;
const REPO = "o/r";
const ADMIN = "k3y-Zq9-unique-admin-secret";
const WRONG = "wrong-key-value-xyz";
const PATH = "/panel/api/proposals/publish";

function fakeKv() {
  const m = new Map<string, string>();
  return {
    m,
    get: async (k: string) => m.get(k) ?? null,
    put: async (k: string, v: string) => void m.set(k, v),
    delete: async (k: string) => void m.delete(k),
  };
}
function mkEnv(kv = fakeKv()): any {
  return { PANEL_TOKEN: "pw", ADMIN_TOKEN: ADMIN, ALLOWED_REPOS: REPO, GITHUB_TOKEN: "x", OAUTH_KV: kv };
}

function cellYaml(id: string): string {
  const n = id.slice(2);
  return `id: ${id}\ntitle: Cell ${id}\ngoal: |\n  Do ${id}.\nallowed_paths:\n  - src/f${n}.ts\noutputs:\n  - src/f${n}.ts\nacceptance:\n  - cmd: node --test test/f${n}.test.ts\n`;
}

/** main with a blueprint, the existing cell C-001 and proposals/wave-b/ holding the given cells. */
function setup(ids: string[] = ["C-002", "C-003"], extra: Record<string, string> = {}): FakeGitHub {
  const fake = new FakeGitHub();
  const files: Record<string, string> = {
    "blueprint.yaml": KIT_FILES["blueprint.yaml"] as string,
    "cells/C-001.yaml": cellYaml("C-001"),
    "proposals/wave-b/PROPOSAL.md": "# Wave B\n\nFinal: yes\n\n| id | title | depends on | outputs |\n|---|---|---|---|\n",
  };
  for (const id of ids) files[`proposals/wave-b/${id}.yaml`] = cellYaml(id);
  fake.commit("main", { ...files, ...extra }, "setup");
  return fake;
}

async function shaOf(fake: FakeGitHub): Promise<string> {
  return (await fake.proposalsTree(REPO, "main"))!.waveShas["wave-b"];
}
async function body(fake: FakeGitHub): Promise<Record<string, unknown>> {
  return { repo: REPO, wave: "wave-b", tree_sha: await shaOf(fake), admin_key: ADMIN };
}
async function post(env: any, b: unknown, fake: FakeGitHub, auth = true): Promise<Response> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (auth) headers.cookie = `${COOKIE}=${await makeSession(env)}`;
  const req = new Request(`https://x.test${PATH}`, { method: "POST", headers, body: typeof b === "string" ? b : JSON.stringify(b) });
  const deps: ActionDeps = { api: fake, opts: engineOptions(env) };
  return (await handlePanelAction(req, env, ctx, PATH, deps))!;
}
const mainMessage = (f: FakeGitHub) => f.commits.get(f.refs.get("main")!)!.message;

test("publish: success commits the cells as 'plan: publish <wave>' and answers the publishPlan text", async () => {
  const fake = setup();
  const res = await post(mkEnv(), await body(fake), fake);
  assert.equal(res.status, 200);
  const j = await res.json();
  assert.equal(j.ok, true);
  assert.match(j.result, /^OK published 2 cell\(s\): C-002, C-003/);
  assert.equal(mainMessage(fake), "plan: publish wave-b");
  assert.ok(fake.file("main", "cells/C-002.yaml"));
  assert.ok(fake.file("main", "cells/C-003.yaml"));
});

test("publish: wrong, missing or unconfigured key is 403 and nothing is read or written", async () => {
  const fake = setup();
  const b = await body(fake);
  const reads = fake.callCount("proposalsTree");
  for (const k of [undefined, "", WRONG]) {
    const res = await post(mkEnv(), { ...b, admin_key: k }, fake);
    assert.equal(res.status, 403);
    assert.deepEqual(await res.json(), { error: "forbidden" });
  }
  const env = mkEnv();
  delete env.ADMIN_TOKEN;
  assert.equal((await post(env, b, fake)).status, 403);
  assert.equal(fake.callCount("proposalsTree"), reads);
  assert.equal(fake.callCount("commitFiles"), 0);
  assert.equal(fake.file("main", "cells/C-002.yaml"), undefined);
});

test("publish: no cookie is 401 and GET is 405", async () => {
  const fake = setup();
  const env = mkEnv();
  assert.equal((await post(env, await body(fake), fake, false)).status, 401);
  const req = new Request(`https://x.test${PATH}`, { headers: { cookie: `${COOKIE}=${await makeSession(env)}` } });
  assert.equal((await handlePanelAction(req, env, ctx, PATH, { api: fake, opts: engineOptions(env) }))!.status, 405);
});
