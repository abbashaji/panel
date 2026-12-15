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

test("publish: a stale tree sha is refused with a clear text and nothing is committed", async () => {
  const fake = setup();
  const b = await body(fake);
  let res = await post(mkEnv(), { ...b, tree_sha: "0".repeat(40) }, fake);
  assert.equal(res.status, 409);
  let j = await res.json();
  assert.equal(j.ok, false);
  assert.equal(j.result, "proposal changed, reload and review again");
  // the proposal really changes after the owner read it
  fake.commit("main", { "proposals/wave-b/PROPOSAL.md": "# Changed\n\nFinal: yes\n" }, "edit proposal");
  res = await post(mkEnv(), b, fake);
  assert.equal(res.status, 409);
  j = await res.json();
  assert.equal(j.result, "proposal changed, reload and review again");
  assert.equal(fake.callCount("commitFiles"), 0);
  assert.equal(fake.file("main", "cells/C-002.yaml"), undefined);
});

test("publish: an invalid proposal is refused with the reasons and nothing is committed", async () => {
  const bad = setup(["C-002"], { "proposals/wave-b/C-002.yaml": cellYaml("C-009") });
  let res = await post(mkEnv(), await body(bad), bad);
  assert.equal(res.status, 422);
  let j = await res.json();
  assert.equal(j.ok, false);
  assert.match(j.result, /named after its own id/);
  assert.equal(bad.callCount("commitFiles"), 0);

  const low = setup(["C-002"], { "cells/C-005.yaml": cellYaml("C-005") });
  res = await post(mkEnv(), await body(low), low);
  assert.equal(res.status, 422);
  j = await res.json();
  assert.match(j.result, /greater than the highest existing id/);
  assert.equal(low.callCount("commitFiles"), 0);
  assert.equal(low.file("main", "cells/C-002.yaml"), undefined);
});

test("publish: an already published proposal is refused", async () => {
  const fake = setup();
  const env = mkEnv();
  const b = await body(fake);
  assert.equal((await post(env, b, fake)).status, 200);
  const res = await post(env, b, fake);
  assert.equal(res.status, 409);
  const j = await res.json();
  assert.equal(j.ok, false);
  assert.match(j.result, /ALREADY_PUBLISHED/);
  assert.equal(fake.callCount("commitFiles"), 1);
});

test("publish: more than 12 cells are refused", async () => {
  const ids = Array.from({ length: 13 }, (_, i) => `C-${String(i + 2).padStart(3, "0")}`);
  const fake = setup(ids);
  const res = await post(mkEnv(), await body(fake), fake);
  assert.equal(res.status, 422);
  const j = await res.json();
  assert.match(j.result, /exceeds the maximum of 12/);
  assert.equal(fake.callCount("commitFiles"), 0);
});

test("publish: a failing GitHub write is a 502 without details and main is unchanged", async () => {
  const fake = setup();
  const b = await body(fake);
  const before = fake.refs.get("main");
  fake.failNext.commitFiles = new Error("boom secret detail");
  const res = await post(mkEnv(), b, fake);
  assert.equal(res.status, 502);
  const text = await res.text();
  assert.deepEqual(JSON.parse(text), { error: "upstream_error" });
  assert.ok(!text.includes("secret"));
  assert.equal(fake.refs.get("main"), before);
  assert.equal(fake.file("main", "cells/C-002.yaml"), undefined);
});

test("publish: a moved main (fast-forward refused) is reported and nothing is published", async () => {
  const fake = setup();
  const b = await body(fake);
  const real = fake.fastForward.bind(fake);
  fake.fastForward = async () => "not_ff" as const;
  const res = await post(mkEnv(), b, fake);
  fake.fastForward = real;
  assert.equal(res.status, 409);
  const j = await res.json();
  assert.equal(j.ok, false);
  assert.match(j.result, /PUBLISH_FAILED/);
  assert.equal(fake.file("main", "cells/C-002.yaml"), undefined);
});

function captureLogs() {
  const lines: string[] = [];
  const names = ["log", "info", "warn", "error", "debug"] as const;
  const orig: Record<string, unknown> = {};
  const fmt = (x: unknown) => (typeof x === "string" ? x : x instanceof Error ? `${x.message}\n${x.stack ?? ""}` : JSON.stringify(x));
  for (const n of names) {
    orig[n] = console[n];
    (console as any)[n] = (...a: unknown[]) => void lines.push(a.map(fmt).join(" "));
  }
  return {
    lines,
    restore() {
      for (const n of names) (console as any)[n] = orig[n];
    },
  };
}

test("publish: the admin key never appears in any response or log line", async () => {
  const logs = captureLogs();
  const texts: string[] = [];
  try {
    const run = async (fake: FakeGitHub, b: unknown) => {
      const res = await post(mkEnv(), b, fake);
      texts.push(await res.text());
    };
    const ok = setup();
    const okBody = await body(ok);
    await run(ok, { ...okBody, tree_sha: "0".repeat(40) }); // stale
    await run(ok, { ...okBody, admin_key: WRONG }); // wrong key
    await run(ok, { ...okBody, admin_key: undefined }); // missing key
    const bad = setup(["C-002"], { "proposals/wave-b/C-002.yaml": cellYaml("C-009") });
    await run(bad, await body(bad)); // invalid
    const failing = setup();
    failing.failNext.commitFiles = new Error(`boom ${ADMIN}`); // even an upstream error that holds the key
    await run(failing, await body(failing));
    await run(ok, okBody); // success
    await run(ok, okBody); // already published
  } finally {
    logs.restore();
  }
  assert.equal(texts.length, 7);
  for (const t of texts) {
    assert.ok(!t.includes(ADMIN));
    assert.ok(!t.includes(WRONG));
  }
  for (const l of logs.lines) {
    assert.ok(!l.includes(ADMIN));
    assert.ok(!l.includes(WRONG));
  }
});

test("publish: rate limited to 5 attempts a minute per repo", async () => {
  const realNow = Date.now;
  Date.now = () => 1_800_000_000_000;
  try {
    const fake = setup();
    const env = mkEnv();
    const b = { ...(await body(fake)), tree_sha: "0".repeat(40) };
    for (let i = 0; i < 5; i++) assert.equal((await post(env, b, fake)).status, 409);
    const res = await post(env, b, fake);
    assert.equal(res.status, 429);
    assert.equal(res.headers.get("retry-after"), "60");
    assert.equal(fake.file("main", "cells/C-002.yaml"), undefined);
  } finally {
    Date.now = realNow;
  }
});

test("publish: bad inputs are 400, an unknown wave is 404, a missing KV is 503", async () => {
  const fake = setup();
  const b = await body(fake);
  const env = mkEnv();
  for (const bad of [{ ...b, wave: "../x" }, { ...b, wave: 7 }, { ...b, tree_sha: "nope" }, { ...b, tree_sha: undefined }, { ...b, repo: "evil/repo" }]) {
    assert.equal((await post(env, bad, fake)).status, 400);
  }
  assert.equal((await post(env, "{nope", fake)).status, 400);
  assert.equal((await post(env, "x".repeat(5000), fake)).status, 413);
  assert.equal((await post(env, { ...b, wave: "wave-z" }, fake)).status, 404);
  const noKv = mkEnv();
  delete noKv.OAUTH_KV;
  assert.equal((await post(noKv, b, fake)).status, 503);
  assert.equal(fake.callCount("commitFiles"), 0);
});
