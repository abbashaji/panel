// plan_advice.test.ts (C-386): the plan text and the propose_plan description carry the same advice about tests.
import { test } from "node:test";
import assert from "node:assert/strict";

import { blobSha, serialiseApproval } from "../src/approvals.ts";
import * as engine from "../src/engine.ts";
import { PLAN_TEST_ADVICE } from "../src/next_work_plan.ts";
import { buildServer, toolHandlers, type Env } from "../src/tools.ts";
import { FakeGitHub } from "./fakegh.ts";

const NL = String.fromCharCode(10);
const lines = (...l: string[]) => l.join(NL) + NL;
const INTENT = lines("---", "id: I-001", "kind: intent", "title: Add exports", "---", "Owners want CSV export.");

test("the plan text contains the advice", async () => {
  engine.clearPlanCache();
  const approval = serialiseApproval({ id: "A-0001", target: "intents/I-001.md", blob: await blobSha(INTENT), kind: "intent", verdict: "approve", by: "owner", at: "2026-01-01T00:00:00Z", note: "" });
  const fx = new FakeGitHub();
  fx.commit("main", { "blueprint.yaml": lines("project: demo", "lease_minutes: 60"), "intents/I-001.md": INTENT, "approvals/A-0001.yaml": approval }, "plan");
  (fx as any).listTree = async (_repo: string, ref: string) => {
    const head = fx.refs.get(ref)!;
    const treeOid = fx.commits.get(head)!.tree;
    const entries = await Promise.all(Object.entries(fx.trees.get(treeOid)!).map(async ([path, text]) => ({ path, sha: await blobSha(text), type: "blob" as const })));
    return { head, treeOid, entries };
  };
  let n = 0;
  const opts: engine.EngineOptions = { mainBranch: "main", historyPages: 5, now: () => fx.clock, sleep: async (ms) => fx.tick(ms), uuid: () => `u${++n}` };
  const env = { GITHUB_TOKEN: "t", DEFAULT_REPO: "o/r" } as Env;
  const reply = await toolHandlers(env, opts, () => fx, { name: "alice", repos: ["o/r"] }).next_work({});
  assert.ok(reply.startsWith("CLAIMED W-001 "), reply);
  assert.ok(reply.includes(PLAN_TEST_ADVICE), reply);
});

test("the propose_plan description contains the advice", () => {
  const server = buildServer({ GITHUB_TOKEN: "t", DEFAULT_REPO: "o/r" } as Env, () => new FakeGitHub());
  const description: string = (server as any)._registeredTools.propose_plan.description;
  assert.ok(description.includes(PLAN_TEST_ADVICE), description);
});
