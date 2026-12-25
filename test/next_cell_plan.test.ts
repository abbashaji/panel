// next_cell with a W id (cell C-390): claims exactly that plan, also with zero cells, and never falls back to other work.
import assert from "node:assert/strict";
import { test } from "node:test";
import { blobSha } from "../src/approvals.ts";
import * as engine from "../src/engine.ts";
import { COOKIE, makeSession } from "../src/panel/auth.ts";
import { handleOwnerRoute } from "../src/panel/owner_routes.ts";
import { engineOptions, toolHandlers } from "../src/tools.ts";
import { FakeGitHub } from "./fakegh.ts";

const REPO = "o/r";
const ADMIN = "k3y-Zq9-unique-admin-secret";
const PATH = "/panel/api/approvals";
const TARGET = "intents/I-001.md";
const INTENT = "---\nid: I-001\nkind: intent\ntitle: An idea\n---\nThe owner's words.\n";

async function setup(approve: boolean, extra: Record<string, string> = {}) {
  engine.clearPlanCache();
  const fake = new FakeGitHub();
  fake.commit("main", { "blueprint.yaml": "project: demo\nlease_minutes: 60\n", [TARGET]: INTENT, ...extra }, "install");
  (fake as any).listTree = async (_repo: string, ref: string) => {
    const head = fake.refs.get(ref)!;
    const treeOid = fake.commits.get(head)!.tree;
    const entries = await Promise.all(Object.entries(fake.trees.get(treeOid)!).map(async ([path, text]) => ({ path, sha: await blobSha(text), type: "blob" as const })));
    return { head, treeOid, entries };
  };
  const env: any = { PANEL_TOKEN: "pw", ADMIN_TOKEN: ADMIN, ALLOWED_REPOS: REPO, DEFAULT_REPO: REPO, GITHUB_TOKEN: "x" };
  const store = new Map<string, string>();
  env.OAUTH_KV = { get: async (k: string) => store.get(k) ?? null, put: async (k: string, v: string) => void store.set(k, v), delete: async (k: string) => void store.delete(k) };
  let n = 0;
  const opts: engine.EngineOptions = { mainBranch: "main", historyPages: 5, now: () => fake.clock, sleep: async (ms) => fake.tick(ms), uuid: () => `u${++n}` };
  const as = (name: string) => toolHandlers(env, opts, () => fake, { name, repos: [REPO] });

  if (approve) {
    const body = { repo: REPO, target: TARGET, blob: await blobSha(INTENT), verdict: "approve", admin_key: ADMIN };
    const req = new Request(`https://x.test${PATH}`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: `${COOKIE}=${await makeSession(env)}` },
      body: JSON.stringify(body),
    });
    const res = (await handleOwnerRoute(req, env, PATH, { api: fake, opts: engineOptions(env) }))!;
    assert.equal(res.status, 200, await res.text());
    engine.clearPlanCache();
  }
  const branches = () => [...fake.refs.keys()].filter((b) => /^(cell|plan)\//.test(b));
  return { fake, alice: as("alice"), bob: as("bob"), branches };
}

test("claims the due plan with zero cells, resumes it, refuses another chat, then allows takeover", async () => {
  const { fake, alice, bob } = await setup(true);
  const first = await alice.next_cell({ cell_id: "W-001" });
  assert.ok(first.startsWith("CLAIMED W-001 base="), first);
  assert.ok(first.includes("plans/W-001.yaml"), first);
  const again = await alice.next_cell({ cell_id: "W-001" });
  assert.ok(again.startsWith("RESUME W-001 base="), again);
  assert.match(await bob.next_cell({ cell_id: "W-001" }), /^NOT_READY W-001 held by another chat/);
  fake.tick(61 * 60000);
  const taken = await bob.next_cell({ cell_id: "W-001" });
  assert.ok(taken.startsWith("RESUME W-001 base="), taken);
});

test("a plan that is not due, or waits for feedback, is NOT_READY", async () => {
  const { fake, alice, branches } = await setup(true);
  assert.match(await alice.next_cell({ cell_id: "W-002" }), /^NOT_READY W-002 not the due plan/);
  assert.deepEqual(branches(), []);
  assert.ok((await alice.next_cell({ cell_id: "W-001" })).startsWith("CLAIMED W-001 "));
  fake.commit("plan/W-001", {}, "feedback(W-001): which one?");
  assert.match(await alice.next_cell({ cell_id: "W-001" }), /^NOT_READY W-001 waits for feedback/);
});

test("with no plan due it never falls back to a ready cell", async () => {
  const cell = "id: C-001\ntitle: Say hello\ngoal: Say hello.\nread:\n  - blueprint.yaml\nallowed_paths:\n  - src/hello.ts\noutputs:\n  - src/hello.ts\nacceptance:\n  - cmd: node --test\n";
  const { alice, branches } = await setup(false, { "cells/C-001.yaml": cell });
  assert.match(await alice.next_cell({ cell_id: "W-001" }), /^NOT_READY W-001 /);
  assert.deepEqual(branches(), []);
});
