import assert from "node:assert/strict";
import { test } from "node:test";
import { INTENT_PATH } from "../src/new_project.ts";
import { COOKIE, makeSession } from "../src/panel/auth.ts";
import { handleOwnerRoute } from "../src/panel/owner_routes.ts";

const REPO = "abbashaji/panel";
const PATH = "/panel/api/new-project";
const KEY = "admin-secret";
const env: any = { PANEL_TOKEN: "panel-secret", ADMIN_TOKEN: KEY, ALLOWED_REPOS: REPO, DEFAULT_REPO: REPO, GITHUB_TOKEN: "gh-token" };
const opts: any = { mainBranch: "main", historyPages: 5, now: () => 0, sleep: async () => {}, uuid: () => "u" };

async function call(path: string, body: unknown, deps: any, auth = true): Promise<Response> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (auth) headers.cookie = `${COOKIE}=${await makeSession(env)}`;
  const req = new Request(`https://panel.test${path}`, { method: "POST", headers, body: JSON.stringify(body) });
  const res = await handleOwnerRoute(req, env, path, deps);
  assert.ok(res, "route must be owned");
  return res;
}

/** A fake api that holds what the fake installer writes, so newProject can read it back. */
function fake(root: string[] = [], marker: string | null = null) {
  const store = new Map<string, string>();
  const installs: any[] = [];
  const api: any = {
    listDir: async () => root,
    readFiles: async (_repo: string, _ref: string, paths: string[]) =>
      Object.fromEntries(paths.map((p) => [p, store.get(p) ?? (p.endsWith("blueprint-kit.version") ? marker : null)])),
  };
  const newProjectInit: any = async (_api: unknown, _repo: string, _opts: unknown, args: any) => {
    installs.push(args);
    for (const [p, c] of Object.entries(args.extra_files ?? {})) store.set(p, c as string);
    return "OK installed";
  };
  return { api, newProjectInit, installs };
}

test("unauthenticated request is refused and writes nothing", async () => {
  const f = fake();
  const res = await call(PATH, { repo: REPO, idea: "A panel.", admin_key: KEY }, { api: f.api, opts, newProjectInit: f.newProjectInit }, false);
  assert.equal(res.status, 401);
  assert.equal(f.installs.length, 0);
});

test("missing or wrong admin key is 403 and writes nothing", async () => {
  const f = fake();
  const deps = { api: f.api, opts, newProjectInit: f.newProjectInit };
  assert.equal((await call(PATH, { repo: REPO, idea: "A panel." }, deps)).status, 403);
  assert.equal((await call(PATH, { repo: REPO, idea: "A panel.", admin_key: "nope" }, deps)).status, 403);
  assert.equal(f.installs.length, 0);
});

test("repository outside the allow-list is refused", async () => {
  const f = fake();
  const res = await call(PATH, { repo: "someone/else", idea: "A panel.", admin_key: KEY }, { api: f.api, opts, newProjectInit: f.newProjectInit });
  assert.equal(res.status, 400);
  assert.equal(((await res.json()) as any).error, "bad_repo");
  assert.equal(f.installs.length, 0);
});

test("idea of 4097 bytes answers 400 with the validation message", async () => {
  const f = fake();
  const res = await call(PATH, { repo: REPO, idea: "a".repeat(4097), admin_key: KEY }, { api: f.api, opts, newProjectInit: f.newProjectInit });
  assert.equal(res.status, 400);
  const body: any = await res.json();
  assert.match(body.message, /4097/);
  assert.equal(f.installs.length, 0);
});

test("success answers OK with I-001 and writes the intent once", async () => {
  const f = fake();
  const res = await call(PATH, { repo: REPO, idea: "A small panel for my notes.", admin_key: KEY }, { api: f.api, opts, newProjectInit: f.newProjectInit });
  assert.equal(res.status, 200);
  const body: any = await res.json();
  assert.equal(body.ok, true);
  assert.match(body.result, /^OK I-001/);
  assert.equal(f.installs.length, 1);
  assert.ok(INTENT_PATH in f.installs[0].extra_files);
  assert.ok(!JSON.stringify(body).includes(KEY));
});

test("already initialized answers with its message and writes nothing", async () => {
  const f = fake([".github/"], "1.0.0");
  const res = await call(PATH, { repo: REPO, idea: "A small panel.", admin_key: KEY }, { api: f.api, opts, newProjectInit: f.newProjectInit });
  assert.equal(res.status, 200);
  const body: any = await res.json();
  assert.match(body.result, /^ALREADY_INITIALIZED/);
  assert.equal(f.installs.length, 0);
});

test("init-blueprint still behaves as before", async () => {
  const seen: any[] = [];
  const handlers = {
    init_blueprint: async (a: any) => {
      seen.push(a);
      return "OK installed";
    },
  };
  const res = await call("/panel/api/init-blueprint", { repo: REPO, upgrade: true, admin_key: KEY }, { handlers, opts });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, result: "OK installed" });
  assert.deepEqual(seen, [{ repo: REPO, upgrade: true }]);
});

// TEMPORARY DIAG (remove before submit): one line with each scenario's status and start of body.
const diag: Record<string, string> = {};
{
  const f = fake();
  const deps = { api: f.api, opts, newProjectInit: f.newProjectInit };
  const grab = async (label: string, p: Promise<Response>) => {
    try {
      const r = await p;
      diag[label] = `${r.status}:${(await r.text()).slice(0, 70).replace(/[^\w:,{}\/ .-]/g, "")}`;
    } catch (e) {
      diag[label] = `THROW ${String((e as Error).message).slice(0, 70)}`;
    }
  };
  await grab("unauth", call(PATH, { repo: REPO, idea: "x", admin_key: KEY }, deps, false));
  await grab("nokey", call(PATH, { repo: REPO, idea: "x" }, deps));
  await grab("badrepo", call(PATH, { repo: "someone/else", idea: "x", admin_key: KEY }, deps));
  await grab("big", call(PATH, { repo: REPO, idea: "a".repeat(4097), admin_key: KEY }, deps));
  await grab("ok", call(PATH, { repo: REPO, idea: "x", admin_key: KEY }, deps));
}
test(`DIAG ${JSON.stringify(diag)}`, () => {});
