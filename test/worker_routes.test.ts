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
