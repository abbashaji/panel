// worker_routes.test.ts (C-147): the owner routes of wave B, the invite sign-in and the owner view of the state.
// GitHub is replaced by small in-memory fakes; nothing here touches the network.
import assert from "node:assert/strict";
import { test } from "node:test";
import { AuthHandler } from "../src/auth.ts";
import { blobSha, parseApproval } from "../src/approvals.ts";
import { createInvites } from "../src/invites.ts";
import { makeSession } from "../src/panel/auth.ts";
import { ownerViewOf } from "../src/panel/owner_view.ts";
import { handlePanelRequest } from "../src/panel/router.ts";

const KEY = "admin-secret-key";
const REPO = "o/r";
const SHA_A = "a".repeat(40);
const SHA_B = "b".repeat(40);

function fakeKv(): any {
  const m = new Map<string, string>();
  return {
    async get(k: string) {
      return m.get(k) ?? null;
    },
    async put(k: string, v: string) {
      m.set(k, v);
    },
    async delete(k: string) {
      m.delete(k);
    },
    async list(o: { prefix: string }) {
      return { keys: [...m.keys()].filter((k) => k.startsWith(o.prefix)).map((name) => ({ name })), list_complete: true };
    },
  };
}

function makeEnv(): any {
  return { PANEL_TOKEN: "panel-pass", ADMIN_TOKEN: KEY, MCP_AUTH_TOKEN: "mcp-pass", GITHUB_TOKEN: "gh", DEFAULT_REPO: REPO, OAUTH_KV: fakeKv() };
}

async function call(env: any, path: string, body: unknown, deps: any = {}, opts: { cookie?: boolean; method?: string } = {}): Promise<{ status: number; json: any; text: string }> {
  const headers: Record<string, string> = {};
  if (opts.cookie !== false) headers.cookie = `bp_panel=${await makeSession(env)}`;
  const method = opts.method ?? "POST";
  const req = new Request(`https://w.example${path}`, { method, headers, body: method === "GET" ? undefined : JSON.stringify(body) });
  const res = await handlePanelRequest(req, env, {} as any, deps);
  assert.ok(res, "the router must answer");
  const text = await res!.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: res!.status, json, text };
}

/** A repository in memory: files by path, a head that moves with every fast-forward. */
function fakeRepo(files: Record<string, string>) {
  let head = SHA_A;
  let n = 0;
  let made = "";
  const api: any = {
    async listTree() {
      const entries: any[] = [];
      for (const [path, text] of Object.entries(files)) entries.push({ path, sha: await blobSha(text), type: "blob" });
      return { head, treeOid: "c".repeat(40), entries };
    },
    async readFiles(_repo: string, _ref: string, paths: string[]) {
      const out: Record<string, string | null> = {};
      for (const p of paths) out[p] = files[p] ?? null;
      return out;
    },
    async branchTip() {
      return { oid: head, treeOid: "d".repeat(40), committedDate: new Date(0).toISOString() };
    },
    async commitFiles(_repo: string, parent: string, _tree: string, entries: { path: string; content: string | null }[]) {
      if (parent !== head) throw new Error("stale parent");
      for (const e of entries) {
        if (e.content === null) delete files[e.path];
        else files[e.path] = e.content;
      }
      n += 1;
      made = n.toString(16).padStart(40, "e");
      return made;
    },
    async fastForward(_repo: string, _branch: string, oid: string) {
      head = oid;
      return "ok";
    },
  };
  return { api, files };
}

const INTENT = "---\nid: I-001\nkind: intent\ntitle: First intent\n---\nBody\n";
const DECISION = "---\nid: D-001\nkind: decision\ntitle: Use tags\nrule: Deploy only from tags\n---\nWhy\n";
const BASE_FILES = () => ({ "blueprint.yaml": "project: demo\n", "intents/I-001.md": INTENT });

const PATHS = ["/panel/api/approvals", "/panel/api/gate/promote", "/panel/api/invites", "/panel/api/publish-plan", "/panel/api/takeover", "/panel/api/init-blueprint"];

test("every owner route needs the cookie, the POST method and the right key", async () => {
  const env = makeEnv();
  for (const path of PATHS) {
    assert.equal((await call(env, path, {}, {}, { cookie: false })).status, 401, `${path} without cookie`);
    assert.equal((await call(env, path, {}, {}, { method: "GET" })).status, 405, `${path} GET`);
    assert.equal((await call(env, path, { repo: REPO })).status, 403, `${path} without key`);
    const wrong = await call(env, path, { repo: REPO, admin_key: "nope" });
    assert.equal(wrong.status, 403, `${path} wrong key`);
    assert.ok(!wrong.text.includes(KEY));
  }
  const noToken = { ...makeEnv(), ADMIN_TOKEN: undefined };
  assert.equal((await call(noToken, PATHS[0], { repo: REPO, admin_key: "x" })).status, 403, "no ADMIN_TOKEN fails closed");
});

test("approvals writes one approval for the exact blob and never echoes the key", async () => {
  const env = makeEnv();
  const { api, files } = fakeRepo(BASE_FILES());
  const blob = await blobSha(INTENT);
  const ok = await call(env, "/panel/api/approvals", { repo: REPO, target: "intents/I-001.md", blob, verdict: "approve", note: "fine", admin_key: KEY }, { api });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.ok, true);
  assert.equal(ok.json.approval.by, "owner");
  assert.equal(ok.json.path, "approvals/A-0001.yaml");
  assert.ok(!ok.text.includes(KEY));
  const stored = parseApproval(files["approvals/A-0001.yaml"]).approval;
  assert.equal(stored?.blob, blob);
  assert.equal(stored?.verdict, "approve");

  const stale = await call(env, "/panel/api/approvals", { repo: REPO, target: "intents/I-001.md", blob: "0".repeat(40), verdict: "approve", admin_key: KEY }, { api });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.code, "blob_mismatch");
  const missing = await call(env, "/panel/api/approvals", { repo: REPO, target: "intents/I-404.md", blob, verdict: "approve", admin_key: KEY }, { api });
  assert.equal(missing.status, 404);
  const bad = await call(env, "/panel/api/approvals", { repo: REPO, target: "intents/I-001.md", blob, verdict: "maybe", admin_key: KEY }, { api });
  assert.equal(bad.status, 400);
  const plan = await call(env, "/panel/api/approvals", { repo: REPO, target: "x", blob, verdict: "approve", admin_key: KEY, repo2: 1 }, { api });
  assert.ok(plan.status >= 400 && plan.status < 500);
});

function gateApi(over: any = {}) {
  const moved: [string, string][] = [];
  const api: any = {
    async refSha() {
      return SHA_A;
    },
    async branchTip() {
      return { oid: SHA_B, treeOid: "d".repeat(40), committedDate: new Date(0).toISOString() };
    },
    async compare() {
      return { ahead: 2, behind: 0, files: ["engine/a.ts", "README.md"] };
    },
    async moveTag(_repo: string, tag: string, sha: string) {
      moved.push([tag, sha]);
      return { ok: true };
    },
    ...over,
  };
  return { api, moved };
}

test("gate promote moves the tag only to the reviewed main sha", async () => {
  const env = makeEnv();
  const { api, moved } = gateApi();
  const ok = await call(env, "/panel/api/gate/promote", { repo: REPO, main_sha: SHA_B, admin_key: KEY }, { api });
  assert.equal(ok.status, 200);
  assert.deepEqual(moved, [["gate", SHA_B]]);
  assert.ok(!ok.text.includes(KEY));

  const stale = await call(env, "/panel/api/gate/promote", { repo: REPO, main_sha: SHA_A, admin_key: KEY }, { api });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.code, "main_moved");
  assert.equal(stale.json.main_sha, SHA_B);
  assert.equal(moved.length, 1);

  const badSha = await call(env, "/panel/api/gate/promote", { repo: REPO, main_sha: "zz", admin_key: KEY }, { api });
  assert.equal(badSha.status, 400);

  const idle = gateApi({ async compare() { return { ahead: 1, behind: 0, files: ["README.md"] }; } });
  const none = await call(env, "/panel/api/gate/promote", { repo: REPO, main_sha: SHA_B, admin_key: KEY }, { api: idle.api });
  assert.equal(none.status, 409);
  assert.equal(none.json.code, "nothing_pending");
});

test("gate promote answers with the two git commands when the token may not move tags", async () => {
  const env = makeEnv();
  const { api } = gateApi({ async moveTag() { return { ok: false, reason: "forbidden" }; } });
  const res = await call(env, "/panel/api/gate/promote", { repo: REPO, main_sha: SHA_B, admin_key: KEY }, { api });
  assert.equal(res.status, 409);
  assert.equal(res.json.code, "refused");
  assert.equal(res.json.instructions.length, 2);
  assert.ok(res.json.instructions[0].includes(SHA_B));
});

test("publish-plan, takeover and init-blueprint reuse the connector handlers", async () => {
  const env = { ...makeEnv(), BUILD_REPO: "someone/panel" };
  const calls: [string, any][] = [];
  const handlers = {
    async publish_plan(a: any) {
      calls.push(["publish_plan", a]);
      return "OK published 1 cell(s): C-200. Call next_cell.";
    },
    async takeover(a: any) {
      calls.push(["takeover", a]);
      return `RELEASED ${a.cell_id}: handed over (key ${a.admin_key})`;
    },
    async init_blueprint(a: any) {
      calls.push(["init_blueprint", a]);
      return "ALREADY_INITIALIZED: kit is current";
    },
  };
  const pub = await call(env, "/panel/api/publish-plan", { repo: REPO, cells: [{ id: "C-200", yaml: "id: C-200\n" }], message: "wave", admin_key: KEY }, { handlers });
  assert.equal(pub.status, 200);
  assert.equal(pub.json.ok, true);
  assert.equal(calls[0][0], "publish_plan");
  assert.equal(calls[0][1].repo, REPO);
  assert.equal(calls[0][1].cells.length, 1);
  const noCells = await call(env, "/panel/api/publish-plan", { repo: REPO, admin_key: KEY }, { handlers });
  assert.equal(noCells.status, 400);

  const take = await call(env, "/panel/api/takeover", { repo: REPO, cell_id: "C-001", force: true, admin_key: KEY }, { handlers });
  assert.equal(take.json.ok, true);
  assert.equal(calls[1][1].force, true);
  assert.equal(calls[1][1].handoff, false);
  assert.ok(!take.text.includes(KEY), "the key is redacted from the answer");
  const badCell = await call(env, "/panel/api/takeover", { repo: REPO, cell_id: "nope", admin_key: KEY }, { handlers });
  assert.equal(badCell.status, 400);

  const init = await call(env, "/panel/api/init-blueprint", { repo: REPO, upgrade: true, admin_key: KEY }, { handlers });
  assert.equal(init.json.ok, true);
  assert.equal(calls[2][1].upgrade, true);
  const other = await call(env, "/panel/api/init-blueprint", { repo: "x/y", admin_key: KEY }, { handlers });
  assert.equal(other.status, 400, "a repo outside the allow-list is refused");
});

test("invites: create returns the token once, list never does, revoke stops redemption", async () => {
  const env = makeEnv();
  const created = await call(env, "/panel/api/invites", { action: "create", name: "Alice", repos: [REPO], admin_key: KEY });
  assert.equal(created.status, 200);
  assert.match(created.json.token, /^[0-9a-f]{64}$/);
  const listed = await call(env, "/panel/api/invites", { action: "list", admin_key: KEY });
  assert.equal(listed.json.invites.length, 1);
  assert.equal(listed.json.invites[0].state, "open");
  assert.ok(!listed.text.includes(created.json.token));
  assert.ok(!created.text.includes(KEY));

  const bad = await call(env, "/panel/api/invites", { action: "create", name: "owner", repos: [REPO], admin_key: KEY });
  assert.equal(bad.status, 400);
  const noRepos = await call(env, "/panel/api/invites", { action: "create", name: "Bob", repos: [], admin_key: KEY });
  assert.equal(noRepos.status, 400);
  assert.equal((await call(env, "/panel/api/invites", { action: "zap", admin_key: KEY })).status, 400);

  const id = listed.json.invites[0].id;
  assert.equal((await call(env, "/panel/api/invites", { action: "revoke", id: "short", admin_key: KEY })).status, 400);
  assert.equal((await call(env, "/panel/api/invites", { action: "revoke", id, admin_key: KEY })).status, 200);
  assert.equal((await call(env, "/panel/api/invites", { action: "revoke", id, admin_key: KEY })).status, 404);
  await assert.rejects(createInvites(env.OAUTH_KV).redeemInvite(created.json.token), /revoked/);
});

function authorizeRequest(fields: Record<string, string>): Request {
  return new Request("https://w.example/authorize", {
    method: "POST",
    body: new URLSearchParams({ oauth_req: JSON.stringify({ scope: ["mcp"] }), ...fields }),
  });
}

function providerOf(env: any) {
  const seen: any[] = [];
  env.OAUTH_PROVIDER = {
    async completeAuthorization(a: any) {
      seen.push(a);
      return { redirectTo: "https://client.example/cb?code=1" };
    },
  };
  return seen;
}

test("the connector sign-in page mints a grant from an invite, once", async () => {
  const env = makeEnv();
  const seen = providerOf(env);
  const created = await call(env, "/panel/api/invites", { action: "create", name: "Alice", repos: [REPO], admin_key: KEY });
  const token = created.json.token;

  const res = await AuthHandler.fetch(authorizeRequest({ invite: token }), env);
  assert.equal(res.status, 302);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].userId, "Alice");
  assert.deepEqual(seen[0].props, { name: "Alice", repos: [REPO] });

  const again = await AuthHandler.fetch(authorizeRequest({ invite: token }), env);
  assert.equal(again.status, 401, "an invite works once");
  const unknown = await AuthHandler.fetch(authorizeRequest({ invite: "f".repeat(64) }), env);
  assert.equal(unknown.status, 401);
  assert.equal(seen.length, 1);
});

test("the owner password path of the sign-in page is unchanged", async () => {
  const env = makeEnv();
  const seen = providerOf(env);
  const ok = await AuthHandler.fetch(authorizeRequest({ password: "mcp-pass" }), env);
  assert.equal(ok.status, 302);
  assert.equal(seen[0].userId, "owner");
  assert.deepEqual(seen[0].props, { name: "owner", repos: ["*"] });
  const wrong = await AuthHandler.fetch(authorizeRequest({ password: "nope" }), env);
  assert.equal(wrong.status, 401);
  const neither = await AuthHandler.fetch(authorizeRequest({}), env);
  assert.equal(neither.status, 401);
  // a wrong password is not rescued by a valid invite
  const created = await call(env, "/panel/api/invites", { action: "create", name: "Cy", repos: [REPO], admin_key: KEY });
  const mixed = await AuthHandler.fetch(authorizeRequest({ password: "nope", invite: created.json.token }), env);
  assert.equal(mixed.status, 401);
  assert.equal(seen.length, 1);
});

test("the owner view lists proposed artifacts, decisions in force and pending gate changes", async () => {
  const { api, files } = fakeRepo({ ...BASE_FILES(), "decisions/D-001.md": DECISION });
  const gate = gateApi();
  Object.assign(api, { refSha: gate.api.refSha, compare: gate.api.compare });
  const before = await ownerViewOf(api, REPO, "main", files["blueprint.yaml"], { "C-001": "done" });
  assert.equal(before.inbox?.artifacts?.intent?.length, 1);
  assert.equal(before.inbox?.artifacts?.intent?.[0].title, "First intent");
  assert.equal(before.inbox?.artifacts?.intent?.[0].blob, await blobSha(INTENT));
  assert.equal(before.inbox?.artifacts?.decision?.[0].id, "D-001");
  assert.equal(before.inbox?.decisions_in_force, undefined);
  assert.deepEqual(before.inbox?.pending_gate?.changed_files, ["engine/a.ts"]);
  assert.equal(before.status?.pending_gate, 1);
  assert.equal(before.status?.cells.total, 1);

  const env = makeEnv();
  const decided = await call(env, "/panel/api/approvals", { repo: REPO, target: "decisions/D-001.md", blob: await blobSha(DECISION), verdict: "approve", admin_key: KEY }, { api });
  assert.equal(decided.status, 200);
  const after = await ownerViewOf(api, REPO, "main", files["blueprint.yaml"], {});
  assert.deepEqual(after.inbox?.decisions_in_force, [{ id: "D-001", rule: "Deploy only from tags" }]);
  assert.equal(after.inbox?.artifacts?.decision, undefined);
  assert.equal(after.inbox?.artifacts?.intent?.length, 1);
  assert.equal(after.status?.artifacts.accepted, 1);
});

test("the owner view leaves absent what it cannot read", async () => {
  assert.deepEqual(await ownerViewOf({} as any, REPO, "main", null, {}), {});
  const broken: any = { async listTree() { throw new Error("boom"); } };
  assert.deepEqual(await ownerViewOf(broken, REPO, "main", null, {}), {});
  const quiet = fakeRepo({ "blueprint.yaml": "project: demo\n" });
  const view = await ownerViewOf(quiet.api, REPO, "main", "project: demo\n", { "C-001": "done" });
  assert.equal(view.inbox, undefined, "nothing waits for the owner");
  assert.equal(view.status?.artifacts.total, 0);
});
