// next_work_plan_nocells.test.ts (C-300): a repository without cells still gets its plan item.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

import { blobSha, serialiseApproval, type Approval } from "../src/approvals.ts";
import * as engine from "../src/engine.ts";
import { toolHandlers, type Env } from "../src/tools.ts";
import { FakeGitHub } from "./fakegh.ts";

beforeEach(() => engine.clearPlanCache());

const NL = String.fromCharCode(10);
const lines = (...l: string[]) => l.join(NL) + NL;
const BLUEPRINT = lines("project: demo", "lease_minutes: 60");
const INTENT = lines("---", "id: I-001", "kind: intent", "title: An idea", "---", "The owner's words.");
const ALICE = { name: "alice", repos: ["o/r"] };

async function approval(verdict: Approval["verdict"]): Promise<Record<string, string>> {
  const a: Approval = { id: "A-0001", target: "intents/I-001.md", blob: await blobSha(INTENT), kind: "intent", verdict, by: "owner", at: "2026-01-01T00:00:00Z", note: "" };
  return { "approvals/A-0001.yaml": serialiseApproval(a) };
}

function seed(extra: Record<string, string>): FakeGitHub {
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

function handlers(fx: FakeGitHub) {
  const m = new Map<string, string>();
  const kv: any = { get: async (k: string) => m.get(k) ?? null, put: async (k: string, v: string) => void m.set(k, v), delete: async (k: string) => void m.delete(k) };
  let n = 0;
  const opts: engine.EngineOptions = { mainBranch: "main", historyPages: 5, now: () => fx.clock, sleep: async (ms) => fx.tick(ms), uuid: () => `u${++n}` };
  const env = { GITHUB_TOKEN: "t", DEFAULT_REPO: "o/r", OAUTH_KV: kv } as Env;
  return toolHandlers(env, opts, () => fx, ALICE);
}
const first = (reply: string) => reply.split(NL)[0];

test("an accepted intent and no cells: plan W-001 is claimed with the quoted intent", async () => {
  const fx = seed({ "intents/I-001.md": INTENT, ...(await approval("approve")) });
  const h = handlers(fx);
  const reply = await h.next_work({});
  assert.ok(first(reply).startsWith("CLAIMED W-001 base="), reply);
  assert.ok(reply.includes("> The owner's words."), reply);
  assert.ok(reply.includes("first cell id C-001"), reply);
  assert.ok(reply.includes("call submit_cell (cell_id: W-001"), reply);
  assert.ok(await fx.branchTip("o/r", "plan/W-001"));
  assert.ok(first(await h.next_work({})).startsWith("RESUME W-001 base="));
});

test("a proposed or rejected intent and no cells: no plan", async () => {
  for (const extra of [{}, await approval("reject")]) {
    const fx = seed({ "intents/I-001.md": INTENT, ...extra });
    const reply = await handlers(fx).next_work({});
    assert.ok(!first(reply).includes("W-001"), reply);
    assert.ok(![...fx.refs.keys()].some((b) => b.startsWith("plan/")));
  }
});

test("a repository with cells behaves as before: build work is claimed", async () => {
  const cell = lines("id: C-001", "title: t", "goal: g", "provides:", '  - "src/a.py: def f()"', "allowed_paths: [src/a.py]", "outputs: [src/a.py]", "acceptance:", '  - cmd: "true"');
  const fx = seed({ "cells/C-001.yaml": cell });
  const reply = await handlers(fx).next_work({});
  assert.ok(first(reply).startsWith("CLAIMED C-001 "), reply);
  assert.ok(![...fx.refs.keys()].some((b) => b.startsWith("plan/")));
});

test("a fresh install (only cells/.gitkeep and the template) with an accepted intent gets plan W-001", async () => {
  const fx = seed({ "cells/.gitkeep": "", "cells/_TEMPLATE.yaml": lines("id: C-000"), "intents/I-001.md": INTENT, ...(await approval("approve")) });
  const reply = await handlers(fx).next_work({});
  assert.ok(first(reply).startsWith("CLAIMED W-001 base="), reply);
});
