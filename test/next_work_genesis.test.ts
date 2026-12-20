// next_work_genesis.test.ts (C-184): genesis items of next_work come first (design brief 4.4 and 4.9).
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

import { blobSha, serialiseApproval, type Approval } from "../src/approvals.ts";
import * as engine from "../src/engine.ts";
import { toolHandlers, type Env } from "../src/tools.ts";
import { FakeGitHub } from "./fakegh.ts";

beforeEach(() => engine.clearPlanCache());

const NL = String.fromCharCode(10);
const lines = (...l: string[]) => l.join(NL) + NL;
const BLUEPRINT = lines("project: demo", "lease_minutes: 60", "context:", "  - docs/charter.md", "  - docs/glossary.md", "context_budget_kb: 8");
const intent = (id: string) => lines("---", `id: ${id}`, "kind: intent", "title: An idea", "---", "The owner's words.");
const ALICE = { name: "alice", repos: ["o/r"] };
const BOB = { name: "bob", repos: ["o/r"] };

async function approval(target: string, text: string, verdict: Approval["verdict"], note = ""): Promise<Record<string, string>> {
  const a: Approval = { id: "A-0001", target, blob: await blobSha(text), kind: "intent", verdict, by: "owner", at: "2026-01-01T00:00:00Z", note };
  return { "approvals/A-0001.yaml": serialiseApproval(a) };
}

function seed(extra: Record<string, string> = {}): FakeGitHub {
  const fx = new FakeGitHub();
  fx.commit("main", { "blueprint.yaml": BLUEPRINT, ...extra }, "install");
  (fx as any).listTree = async (_repo: string, ref: string) => {
    const head = fx.refs.get(ref)!;
    const treeOid = fx.commits.get(head)!.tree;
    const entries = await Promise.all(Object.entries(fx.trees.get(treeOid)!).map(async ([path, text]) => ({ path, sha: await blobSha(text), type: "blob" as const })));
    return { head, treeOid, entries };
  };
  return fx;
}

function fakeKv(): any {
  const m = new Map<string, string>();
  return { get: async (k: string) => m.get(k) ?? null, put: async (k: string, v: string) => void m.set(k, v), delete: async (k: string) => void m.delete(k) };
}
const opts = (fx: FakeGitHub): engine.EngineOptions => {
  let n = 0;
  return { mainBranch: "main", historyPages: 5, now: () => fx.clock, sleep: async (ms) => fx.tick(ms), uuid: () => `u${++n}` };
};
const envOf = (): Env => ({ GITHUB_TOKEN: "t", DEFAULT_REPO: "o/r", OAUTH_KV: fakeKv() }) as Env;
const first = (reply: string) => reply.split(NL)[0];
const baseOf = (reply: string) => /base=([0-9a-f]+)/.exec(reply)![1];
const handlers = (fx: FakeGitHub, env = envOf(), who = ALICE) => toolHandlers(env, opts(fx), () => fx, who);

test("installed, no intent, no cells: genesis I-001 is claimed with the interview and the exact files", async () => {
  const fx = seed();
  const reply = await handlers(fx).next_work({});
  assert.ok(first(reply).startsWith("CLAIMED I-001 base="), reply);
  for (const s of ["purpose", "users", "hard constraints", "non-goals", "success test", "- intents/I-001.md", "- docs/charter.md", "- docs/glossary.md"]) assert.ok(reply.includes(s), s);
  assert.ok(!reply.includes("REJECT NOTE"));
  assert.ok(await fx.branchTip("o/r", "genesis/I-001"));
});

test("not due with cells or an accepted intent (a seeded unapproved intent is offered: see new_project_genesis_offer.test.ts)", async () => {
  const cell = lines("id: C-001", "title: t", "goal: g", "provides:", '  - "src/a.py: def f()"', "allowed_paths: [src/a.py]", "outputs: [src/a.py]", "acceptance:", '  - cmd: "true"');
  const t = intent("I-001");
  const cases: Record<string, string>[] = [{ "cells/C-001.yaml": cell }, { "intents/I-001.md": t, ...(await approval("intents/I-001.md", t, "approve")) }];
  for (const files of cases) {
    const fx = seed(files);
    await handlers(fx).next_work({});
    assert.ok(![...fx.refs.keys()].some((b) => b.startsWith("genesis/")));
  }
});

test("a rejected intent: the next id is due and the note is quoted data", async () => {
  const t = intent("I-001");
  const fx = seed({ "intents/I-001.md": t, ...(await approval("intents/I-001.md", t, "reject", "Name the users.")) });
  const reply = await handlers(fx).next_work({});
  assert.ok(first(reply).startsWith("CLAIMED I-002 base="), reply);
  assert.ok(reply.includes("> Name the users."), reply);
});

test("lock and lease: the holder resumes, a teammate is refused, an expired lease is taken over", async () => {
  const fx = seed();
  const env = envOf();
  await handlers(fx, env).next_work({});
  assert.ok(first(await handlers(fx, env).next_work({})).startsWith("RESUME I-001 base="));
  assert.ok((await handlers(fx, env, BOB).next_work({})).startsWith("NONE_READY"));
  fx.tick(61 * 60000);
  const taken = await handlers(fx, env, BOB).next_work({});
  assert.ok(first(taken).startsWith("RESUME I-001 base="), taken);
  assert.ok(first(taken).includes("attempt 1"), taken);
});

test("writes are limited to the intent and the context files, and fenced by base", async () => {
  const fx = seed();
  const h = handlers(fx);
  const base = baseOf(await h.next_work({}));
  for (const path of ["src/x.ts", "intents/I-002.md", "blueprint.yaml", "approvals/A-0009.yaml", "docs/other.md"]) {
    const r = await h.apply_changes({ cell_id: "I-001", base, message: "m", next: "next step", ops: [{ path, content: "x" }] });
    assert.ok(r.startsWith("REJECTED"), `${path}: ${r}`);
  }
  const ok = await h.apply_changes({ cell_id: "I-001", base, message: "m", next: "next step", ops: [{ path: "intents/I-001.md", content: intent("I-001") }] });
  assert.ok(ok.startsWith("ok "), ok);
  const stale = await h.apply_changes({ cell_id: "I-001", base, message: "other", next: "next step", ops: [{ path: "docs/charter.md", content: "c" }] });
  assert.ok(stale.startsWith("CONFLICT"), stale);
});

test("submit validates the files and refuses anything else on the branch", async () => {
  const fx = seed();
  const h = handlers(fx);
  const base = baseOf(await h.next_work({}));
  await h.apply_changes({ cell_id: "I-001", base, message: "m", next: "next step", ops: [{ path: "intents/I-001.md", content: intent("I-001") }] });
  const missing = await h.submit_cell({ cell_id: "I-001", summary: "s" });
  assert.ok(missing.startsWith("REJECTED") && missing.includes("docs/charter.md"), missing);
  fx.commit("genesis/I-001", { "docs/charter.md": "charter", "docs/glossary.md": "terms", "src/x.ts": "x" }, "sneaky");
  const extra = await h.submit_cell({ cell_id: "I-001", summary: "s" });
  assert.ok(extra.startsWith("REJECTED") && extra.includes("src/x.ts"), extra);
  assert.equal(fx.prs.length, 0);
  fx.commit("genesis/I-001", { "src/x.ts": null }, "clean");
  assert.match(await h.submit_cell({ cell_id: "I-001", summary: "s" }), /^PR #\d+ opened/);
  assert.match(await h.ci_result({ cell_id: "I-001" }), /^PENDING I-001/);
});
