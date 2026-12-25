// Integration: login -> state -> reserve -> pinned next_cell -> plain next_cell skips reserved -> release needs the admin key.
// Runs against FakeGitHub (never real GitHub). The reserve action gets readiness from the same fake; release and clear-feedback run the default takeover on it.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { clearPlanCache } from "../src/common.ts";
import { handlePanelRequest } from "../src/panel/router.ts";
import { handlePanelAction, type ActionDeps } from "../src/panel/actions.ts";
import { buildPanelState, clearPanelCache } from "../src/panel/state.ts";
import { toolHandlers } from "../src/tools.ts";
import { warnKey } from "../src/ext.ts";
import { carry, isFeedback } from "../src/trailers.ts";
import { FakeGitHub } from "./fakegh.ts";

const REPO = "o/r";
const ctx = {} as any;

function cellYaml(id: string, after: string[] = []): string {
  return [
    `id: ${id}`, `title: Cell ${id}`, "type: normal", "priority: 0", "goal: |", `  do ${id}`,
    `after: [${after.join(", ")}]`, "provides: []", "read: []", "allowed_paths:", `  - src/${id}.ts`,
    "outputs:", `  - src/${id}.ts`, "acceptance:", "  - cmd: npm test", "notes: ok", "",
  ].join("\n");
}

function fakeKv() {
  const m = new Map<string, string>();
  return {
    m,
    get: async (k: string) => m.get(k) ?? null,
    put: async (k: string, v: string) => void m.set(k, v),
    delete: async (k: string) => void m.delete(k),
  };
}

// C-000 is merged; C-001 and C-002 are both ready.
function setup() {
  const gh = new FakeGitHub();
  gh.commit(
    "main",
    { "blueprint.yaml": "project: demo\nmain_branch: main\n", "cells/C-000.yaml": cellYaml("C-000"), "cells/C-001.yaml": cellYaml("C-001", ["C-000"]), "cells/C-002.yaml": cellYaml("C-002", ["C-000"]) },
    "plan",
  );
  gh.commit("main", {}, "cell(C-000): done (#1)");
  const kv = fakeKv();
  const env: any = { PANEL_TOKEN: "pw", ADMIN_TOKEN: "adm", ALLOWED_REPOS: REPO, GITHUB_TOKEN: "x", OAUTH_KV: kv };
  const opts = { mainBranch: "main", historyPages: 3, now: () => gh.clock, sleep: async () => {}, uuid: () => `u${gh.commits.size}` };
  const tools = toolHandlers(env, opts, () => gh);
  const deps: ActionDeps = {
    api: gh,
    opts,
    readiness: async (e, repo, cell) => {
      const st = await buildPanelState(e, repo, { api: gh, opts });
      const c = st.cells.find((x) => x.id === cell);
      return { ready: c?.status === "ready" || c?.status === "expired", detail: c?.status ?? "unknown cell" };
    },
  };
  return { gh, kv, env, opts, tools, deps };
}

async function login(env: any, opts: any, gh: FakeGitHub): Promise<string> {
  const req = (password: string) =>
    new Request("https://x.test/panel/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password }) });
  const bad = await handlePanelRequest(req("nope"), env, ctx, { api: gh, opts });
  assert.ok(bad && bad.status >= 400 && bad.status < 500, "a wrong password is refused");
  assert.equal(bad!.headers.get("set-cookie"), null);
  const ok = await handlePanelRequest(req("pw"), env, ctx, { api: gh, opts });
  assert.equal(ok!.status, 200);
  const m = /bp_panel=[^;]+/.exec(ok!.headers.get("set-cookie") ?? "");
  assert.ok(m, "login sets the bp_panel cookie");
  return m![0];
}

async function api(env: any, deps: ActionDeps, cookie: string, path: string, body: unknown) {
  const req = new Request(`https://x.test${path}`, { method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify(body) });
  return handlePanelAction(req, env, ctx, path, deps);
}

beforeEach(() => {
  clearPlanCache();
  clearPanelCache();
});

test("state needs the cookie, then lists both ready cells", async () => {
  const { gh, env, opts } = setup();
  const anon = await handlePanelRequest(new Request(`https://x.test/panel/api/state?repo=${REPO}`), env, ctx, { api: gh, opts });
  assert.equal(anon!.status, 401);
  const cookie = await login(env, opts, gh);
  const res = await handlePanelRequest(new Request(`https://x.test/panel/api/state?repo=${REPO}`, { headers: { cookie } }), env, ctx, { api: gh, opts });
  assert.equal(res!.status, 200);
  const st: any = await res!.json();
  const status = (id: string) => st.cells.find((c: any) => c.id === id)?.status;
  assert.equal(status("C-000"), "done");
  assert.equal(status("C-001"), "ready");
  assert.equal(status("C-002"), "ready");
});

test("reserve C-002, then a pinned next_cell claims exactly C-002", async () => {
  const { gh, kv, env, opts, deps, tools } = setup();
  const cookie = await login(env, opts, gh);
  const r = await api(env, deps, cookie, "/panel/api/reserve", { repo: REPO, cell_id: "C-002", who: "Ann" });
  assert.equal(((await r!.json()) as any).status, "reserved");
  assert.ok(kv.m.has(`reserve:${REPO}:C-002`));
  const reply = await tools.next_cell({ repo: REPO, cell_id: "C-002", who: "Ann" });
  assert.match(reply, /^CLAIMED C-002 base=[0-9a-f]{7} repo=o\/r/);
  assert.ok(gh.refs.has("cell/C-002"));
  assert.ok(!gh.refs.has("cell/C-001"), "no other cell was claimed");
  assert.ok(!kv.m.has(`reserve:${REPO}:C-002`), "the reservation is deleted on CLAIMED");
});

test("a pinned call by someone else gets RESERVED and claims nothing", async () => {
  const { gh, env, opts, deps, tools } = setup();
  const cookie = await login(env, opts, gh);
  await api(env, deps, cookie, "/panel/api/reserve", { repo: REPO, cell_id: "C-002", who: "Ann" });
  const reply = await tools.next_cell({ repo: REPO, cell_id: "C-002", who: "Bob" });
  assert.match(reply, /^RESERVED C-002 by Ann/);
  assert.ok(!gh.refs.has("cell/C-002"));
});

test("a plain next_cell skips a reserved cell", async () => {
  const { gh, env, opts, deps, tools } = setup();
  const cookie = await login(env, opts, gh);
  await api(env, deps, cookie, "/panel/api/reserve", { repo: REPO, cell_id: "C-001", who: "Ann" });
  const reply = await tools.next_cell({ repo: REPO });
  assert.match(reply, /^CLAIMED C-002 /);
  assert.ok(!gh.refs.has("cell/C-001"), "the reserved cell stays free");
});

test("release needs the admin key", async () => {
  const { gh, kv, env, opts, deps, tools } = setup();
  const cookie = await login(env, opts, gh);
  await tools.next_cell({ repo: REPO, cell_id: "C-001" });
  const base = { repo: REPO, cell_id: "C-001" };
  const commits = gh.commits.size;
  kv.m.set(warnKey(REPO, "C-001"), "1");
  assert.equal((await api(env, deps, cookie, "/panel/api/release", base))!.status, 403);
  assert.equal((await api(env, deps, cookie, "/panel/api/release", { ...base, admin_key: "wrong" }))!.status, 403);
  assert.equal(gh.commits.size, commits, "nothing is written without the key");
  const ok = await api(env, deps, cookie, "/panel/api/release", { ...base, admin_key: "adm" });
  assert.equal(ok!.status, 200);
  const out: any = await ok!.json();
  assert.equal(out.ok, true);
  assert.match(out.result, /^RELEASED C-001/);
  const tip = (await gh.branchCommits(REPO, "cell/C-001", 1, 1))![0];
  assert.match(tip.message, /^release\(C-001\): handoff/);
  assert.ok(!kv.m.has(warnKey(REPO, "C-001")), "the limit warning is deleted");
});

test("clear feedback resumes a cell with feedback", async () => {
  const { gh, env, opts, deps, tools } = setup();
  const cookie = await login(env, opts, gh);
  await tools.next_cell({ repo: REPO, cell_id: "C-001" });
  const claimed = (await gh.branchCommits(REPO, "cell/C-001", 1, 1))![0];
  gh.commit("cell/C-001", {}, carry(claimed.message, "feedback(C-001): stuck"));
  const res = await api(env, deps, cookie, "/panel/api/clear-feedback", { repo: REPO, cell_id: "C-001", admin_key: "adm" });
  assert.equal(res!.status, 200);
  const out: any = await res!.json();
  assert.equal(out.ok, true);
  assert.match(out.result, /^RESUME C-001/);
  const tip = (await gh.branchCommits(REPO, "cell/C-001", 1, 1))![0];
  assert.ok(!isFeedback(tip.message), "the feedback flag is gone");
});
