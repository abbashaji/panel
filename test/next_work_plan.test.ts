// next_work_plan.test.ts (C-173): plan items of next_work come before build items (design brief 4.4).
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

import { blobSha, serialiseApproval, type Approval } from "../src/approvals.ts";
import * as engine from "../src/engine.ts";
import { toolHandlers, type Env } from "../src/tools.ts";
import { FakeGitHub } from "./fakegh.ts";

beforeEach(() => engine.clearPlanCache());

const NL = String.fromCharCode(10);
const lines = (...l: string[]) => l.join(NL) + NL;
const CELL = (id: string) =>
  lines(`id: ${id}`, "title: t", "goal: g", "provides:", `  - "src/${id}.py: def f()"`, `allowed_paths: [src/${id}.py]`, `outputs: [src/${id}.py]`, "acceptance:", `  - cmd: "true"`);
const BLUEPRINT = lines("project: demo", "lease_minutes: 60");
const INTENT = lines("---", "id: I-001", "kind: intent", "title: Add exports", "---", "Owners want CSV export of the report.");
const PLAN = lines(
  "id: W-001", "kind: plan", "intent: I-001", "continues: false", "assumes: []", "cells:", "  - id: C-003", "    title: t", "    goal: g",
  "    read: [src/a.ts]", "    allowed_paths: [src/]", "    outputs: [src/x.ts]", "    acceptance:", `      - cmd: "true"`,
);
const ALICE = { name: "alice", repos: ["o/r"] };
const BOB = { name: "bob", repos: ["o/r"] };

async function approval(n: number, target: string, text: string, verdict: Approval["verdict"], note = ""): Promise<Record<string, string>> {
  const id = `A-${String(n).padStart(4, "0")}`;
  const a: Approval = { id, target, blob: await blobSha(text), kind: target.startsWith("intents/") ? "intent" : "plan", verdict, by: "owner", at: `2026-01-0${n}T00:00:00Z`, note };
  return { [`approvals/${id}.yaml`]: serialiseApproval(a) };
}

function seed(extra: Record<string, string> = {}): FakeGitHub {
  const fx = new FakeGitHub();
  fx.commit("main", { "blueprint.yaml": BLUEPRINT, "cells/C-001.yaml": CELL("C-001"), "cells/C-002.yaml": CELL("C-002"), ...extra }, "plan");
  // FakeGitHub has no listTree (optional in GitHubApi): the whole tree of a branch with blob shas, like the real one.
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

test("an accepted intent without a plan: the plan is claimed before any build cell", async () => {
  const fx = seed({ "intents/I-001.md": INTENT, ...(await approval(1, "intents/I-001.md", INTENT, "approve")) });
  const h = toolHandlers(envOf(), opts(fx), () => fx, ALICE);
  const reply = await h.next_work({});
  assert.ok(first(reply).startsWith("CLAIMED W-001 base="), first(reply));
  assert.ok(first(reply).includes(" repo=o/r"), first(reply));
  assert.ok(reply.includes("first cell id C-003"), reply);
  assert.ok(reply.includes("plans/W-001.yaml"), reply);
  assert.ok(reply.includes("> Owners want CSV export of the report."), reply);
  assert.ok(!reply.includes("REJECT NOTE"), reply);
  assert.ok(await fx.branchTip("o/r", "plan/W-001"));
});

test("no accepted intent: build work as before", async () => {
  const fx = seed({ "intents/I-001.md": INTENT });
  const reply = await toolHandlers(envOf(), opts(fx), () => fx, ALICE).next_work({});
  assert.ok(first(reply).startsWith("CLAIMED C-001 base="), first(reply));
});

test("her own live plan claim is resumed; a teammate gets build work, not the same plan", async () => {
  const fx = seed({ "intents/I-001.md": INTENT, ...(await approval(1, "intents/I-001.md", INTENT, "approve")) });
  const env = envOf();
  const alice = toolHandlers(env, opts(fx), () => fx, ALICE);
  await alice.next_work({});
  assert.ok(first(await alice.next_work({})).startsWith("RESUME W-001 base="));
  const bob = toolHandlers(env, opts(fx), () => fx, BOB);
  assert.ok(first(await bob.next_work({})).startsWith("CLAIMED C-001 base="));
});

test("a rejected plan is due again with the reject note as binding input", async () => {
  const fx = seed({
    "intents/I-001.md": INTENT,
    "plans/W-001.yaml": PLAN,
    ...(await approval(1, "intents/I-001.md", INTENT, "approve")),
    ...(await approval(2, "plans/W-001.yaml", PLAN, "reject", "Split the export into two cells.")),
  });
  const reply = await toolHandlers(envOf(), opts(fx), () => fx, ALICE).next_work({});
  assert.ok(first(reply).startsWith("CLAIMED W-002 base="), first(reply));
  assert.ok(reply.includes("REJECT NOTE"), reply);
  assert.ok(reply.includes("> Split the export into two cells."), reply);
  assert.ok(reply.includes("first cell id C-004"), reply);
});

test("an approved plan that does not continue is not due again", async () => {
  const fx = seed({
    "intents/I-001.md": INTENT,
    "plans/W-001.yaml": PLAN,
    ...(await approval(1, "intents/I-001.md", INTENT, "approve")),
    ...(await approval(2, "plans/W-001.yaml", PLAN, "approve")),
  });
  const reply = await toolHandlers(envOf(), opts(fx), () => fx, ALICE).next_work({});
  assert.ok(first(reply).startsWith("CLAIMED C-001 base="), first(reply));
});
