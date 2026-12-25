// plan_lifecycle.test.ts (C-389): a plan branch honours cell_signal release and feedback.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

import { blobSha, serialiseApproval, type Approval } from "../src/approvals.ts";
import * as engine from "../src/engine.ts";
import { handlePanelAction, type ActionDeps } from "../src/panel/actions.ts";
import { COOKIE, makeSession } from "../src/panel/auth.ts";
import { mintStewardCode } from "../src/steward_code.ts";
import { stewardToolHandlers, toolHandlers, type Env } from "../src/tools.ts";
import { FakeGitHub } from "./fakegh.ts";

beforeEach(() => engine.clearPlanCache());

const NL = String.fromCharCode(10);
const lines = (...l: string[]) => l.join(NL) + NL;
const CELL = lines("id: C-001", "title: t", "goal: g", "provides:", '  - "src/a.py: def f()"', "allowed_paths: [src/a.py]", "outputs: [src/a.py]", "acceptance:", '  - cmd: "true"');
const INTENT = lines("---", "id: I-001", "kind: intent", "title: Add exports", "---", "CSV export of the report.");
const ALICE = { name: "alice", repos: ["o/r"] };
const BOB = { name: "bob", repos: ["o/r"] };
const HEADING = "OPEN QUESTION FROM THE LAST CHAT";

function fakeKv(): any {
  const m = new Map<string, string>();
  return { get: async (k: string) => m.get(k) ?? null, put: async (k: string, v: string) => void m.set(k, v), delete: async (k: string) => void m.delete(k) };
}
const first = (reply: string) => reply.split(NL)[0];
const baseOf = (reply: string) => /base=(\w+)/.exec(first(reply))![1];

async function setup() {
  const fx = new FakeGitHub();
  const a: Approval = { id: "A-0001", target: "intents/I-001.md", blob: await blobSha(INTENT), kind: "intent", verdict: "approve", by: "owner", at: "2026-01-01T00:00:00Z", note: "" };
  fx.commit("main", { "blueprint.yaml": lines("project: demo", "lease_minutes: 60"), "cells/C-001.yaml": CELL, "intents/I-001.md": INTENT, "approvals/A-0001.yaml": serialiseApproval(a) }, "seed");
  (fx as any).listTree = async (_repo: string, ref: string) => {
    const head = fx.refs.get(ref)!;
    const treeOid = fx.commits.get(head)!.tree;
    const entries = await Promise.all(Object.entries(fx.trees.get(treeOid)!).map(async ([path, text]) => ({ path, sha: await blobSha(text), type: "blob" as const })));
    return { head, treeOid, entries };
  };
  let n = 0;
  const opts: engine.EngineOptions = { mainBranch: "main", historyPages: 5, now: () => fx.clock, sleep: async (ms) => fx.tick(ms), uuid: () => `u${++n}` };
  const env = { GITHUB_TOKEN: "gh-test-token", DEFAULT_REPO: "o/r", OAUTH_KV: fakeKv() } as Env;
  const alice = toolHandlers(env, opts, () => fx, ALICE);
  const bob = toolHandlers(env, opts, () => fx, BOB);
  const tipMessage = async () => (await fx.branchCommits("o/r", "plan/W-001", 1, 1))![0].message;
  const session = async () => {
    const code = await mintStewardCode(env.OAUTH_KV as any, "o/r");
    const reply = await stewardToolHandlers(env, opts, () => fx).steward_next({ repo: "o/r", code });
    return /session=(\S+)/.exec(first(reply))![1];
  };
  return { fx, alice, bob, tipMessage, session };
}

test("a released plan is adopted at once, without counting an attempt", async () => {
  const { alice, bob } = await setup();
  const claim = await alice.next_work({});
  assert.ok(first(claim).startsWith("CLAIMED W-001 base="), first(claim));
  await alice.cell_signal({ repo: "o/r", cell_id: "W-001", base: baseOf(claim), kind: "release", next: "write the plan" });
  const reply = await bob.next_work({});
  assert.ok(first(reply).startsWith("RESUME W-001 base="), first(reply));
  assert.ok(!first(reply).includes("attempt"), first(reply));
  assert.ok(!reply.includes(HEADING), reply);
});

test("a plan with feedback is never handed out; clearing it keeps the question", async () => {
  const { fx, alice, bob, tipMessage, session } = await setup();
  const claim = await alice.next_work({});
  await alice.cell_signal({ repo: "o/r", cell_id: "W-001", base: baseOf(claim), kind: "feedback", text: "CSV or XLSX?" });
  assert.ok(first(await alice.next_work({})).startsWith("CLAIMED C-001 base="));
  fx.tick(3 * 3600 * 1000);
  const later = await bob.next_work({});
  assert.ok(!first(later).includes("W-001"), first(later));

  const steward_session = await session();
  const refused = await alice.takeover({ repo: "o/r", cell_id: "W-001", clear_feedback: true });
  assert.ok(refused.startsWith("NOT_STEWARD"), refused);
  assert.ok((await tipMessage()).startsWith("feedback(W-001)"));
  const cleared = await alice.takeover({ repo: "o/r", cell_id: "W-001", clear_feedback: true, steward_session });
  assert.equal(first(cleared), "RELEASED W-001: feedback cleared");
  assert.match(await tipMessage(), /^release\(W-001\): feedback cleared[\s\S]*know: open question: CSV or XLSX\?/);

  const reply = await bob.next_work({});
  assert.ok(first(reply).startsWith("RESUME W-001 base="), first(reply));
  assert.ok(reply.includes(HEADING), reply);
  assert.ok(reply.includes("> open question: CSV or XLSX?"), reply);
});

test("panel: only clear-feedback accepts a plan id", async () => {
  const env: any = { PANEL_TOKEN: "pw", ADMIN_TOKEN: "adm", ALLOWED_REPOS: "o/r", GITHUB_TOKEN: "x", OAUTH_KV: fakeKv() };
  const deps: ActionDeps = { takeover: async () => "RELEASED W-001: feedback cleared", cellInfo: async () => null };
  const post = async (path: string) => {
    const headers = { "content-type": "application/json", cookie: `${COOKIE}=${await makeSession(env)}` };
    const req = new Request(`https://x.test${path}`, { method: "POST", headers, body: JSON.stringify({ repo: "o/r", cell_id: "W-001", admin_key: "adm", who: "Ann" }) });
    return (await handlePanelAction(req, env, {} as any, path, deps))!;
  };
  assert.equal((await (await post("/panel/api/clear-feedback")).json() as any).ok, true);
  for (const path of ["/panel/api/release", "/panel/api/reserve", "/panel/api/unreserve"]) assert.equal((await post(path)).status, 400, path);
});
