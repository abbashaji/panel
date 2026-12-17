// phase3_next_work.test.ts (C-188): the step 'a fresh chat is handed planning work' of phase 3, proven through next_work with fakes.
// An accepted intent without a plan gives a plan item; once that plan is approved and its cells are merged, the next plan item follows.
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
// continues: true, so a further plan is due once the cells of this one are merged.
const PLAN = lines(
  "id: W-001", "kind: plan", "intent: I-001", "continues: true", "assumes: []", "cells:", "  - id: C-002", "    title: t", "    goal: g",
  "    read: [src/a.ts]", "    allowed_paths: [src/]", "    outputs: [src/x.ts]", "    acceptance:", `      - cmd: "true"`,
);
const ALICE = { name: "alice", repos: ["o/r"] };

async function approval(n: number, target: string, text: string, verdict: Approval["verdict"]): Promise<Record<string, string>> {
  const id = `A-${String(n).padStart(4, "0")}`;
  const a: Approval = { id, target, blob: await blobSha(text), kind: target.startsWith("intents/") ? "intent" : "plan", verdict, by: "owner", at: `2026-01-0${n}T00:00:00Z`, note: "" };
  return { [`approvals/${id}.yaml`]: serialiseApproval(a) };
}

function seed(extra: Record<string, string>): FakeGitHub {
  const fx = new FakeGitHub();
  fx.commit("main", { "blueprint.yaml": BLUEPRINT, "cells/C-001.yaml": CELL("C-001"), ...extra }, "plan");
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
const first = (reply: string) => reply.split(NL)[0];

test("next_work: intent without plan -> plan item; approved plan with merged cells -> next plan item", async () => {
  const intentOk = await approval(1, "intents/I-001.md", INTENT, "approve");
  const fx = seed({ "intents/I-001.md": INTENT, ...intentOk });
  const env = { GITHUB_TOKEN: "t", DEFAULT_REPO: "o/r", OAUTH_KV: fakeKv() } as Env;
  const h = toolHandlers(env, opts(fx), () => fx, ALICE);

  // 1. an accepted intent with no plan: next_work hands out the plan item first
  const one = await h.next_work({});
  assert.ok(first(one).startsWith("CLAIMED W-001 base="), first(one));
  assert.ok(first(one).includes(" repo=o/r"), first(one));
  assert.ok(one.includes("first cell id C-002"), one);
  assert.ok(one.includes("plans/W-001.yaml"), one);
  assert.ok(one.includes("> Owners want CSV export of the report."), one);

  // 2. the plan is approved: it and its cells are published on main, then the wave's cell is merged
  fx.commit("main", { "plans/W-001.yaml": PLAN, "cells/C-002.yaml": CELL("C-002"), ...(await approval(2, "plans/W-001.yaml", PLAN, "approve")) }, "approve plan W-001");
  fx.commit("main", { "src/x.ts": "export const x = 1;" + NL }, "cell(C-002): t");

  // 3. a fresh claim by the same chat: the next plan item, not a build cell and not the old plan again
  const two = await toolHandlers(env, opts(fx), () => fx, ALICE).next_work({});
  assert.ok(first(two).startsWith("CLAIMED W-002 base="), first(two));
  assert.ok(two.includes("first cell id C-003"), two);
  assert.ok(two.includes("plans/W-002.yaml"), two);
  assert.ok(two.includes("> Owners want CSV export of the report."), two);
  assert.ok(!two.includes("REJECT NOTE"), two);
});
