// Phase 4 flow (cell C-311), proven with fakes. Continues test/phase4_genesis_flow.test.ts from the claimed plan item.
// claimed W-001 on a repository with no cells -> write plans/W-001.yaml -> submit_cell -> the plan validator accepts it.
// A plan whose assumes names an unaccepted artifact is refused and opens no pull request.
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
const BLUEPRINT = "project: demo\nlease_minutes: 60\ncontext:\n  - docs/charter.md\n  - docs/glossary.md\ncontext_budget_kb: 8\n";
const OUTPUT: Record<string, string> = {
  [TARGET]: "---\nid: I-001\nkind: intent\ntitle: An idea\n---\nThe owner's words.\n",
  "docs/charter.md": "charter\n",
  "docs/glossary.md": "terms\n",
};

function emptyRepo(): FakeGitHub {
  const fake = new FakeGitHub();
  fake.commit("main", { "blueprint.yaml": BLUEPRINT }, "install");
  (fake as any).listTree = async (_repo: string, ref: string) => {
    const head = fake.refs.get(ref)!;
    const treeOid = fake.commits.get(head)!.tree;
    const entries = await Promise.all(Object.entries(fake.trees.get(treeOid)!).map(async ([path, text]) => ({ path, sha: await blobSha(text), type: "blob" as const })));
    return { head, treeOid, entries };
  };
  return fake;
}

/** Plan for the claimed item W-001; `assumes` is the only thing the tests vary. */
function planText(assumes: string[]): string {
  return [
    "id: W-001",
    "kind: plan",
    "intent: I-001",
    "continues: false",
    `assumes: [${assumes.join(", ")}]`,
    "cells:",
    "  - id: C-001",
    "    title: Say hello",
    "    goal: Add src/hello.ts exporting hello() and a test that proves it.",
    "    read:",
    "      - docs/charter.md",
    "    allowed_paths:",
    "      - src/hello.ts",
    "      - test/hello.test.ts",
    "    outputs:",
    "      - src/hello.ts",
    "      - test/hello.test.ts",
    "    acceptance:",
    "      - cmd: node --test test/hello.test.ts",
    "",
  ].join("\n");
}

/** Same steps as phase4_genesis_flow: genesis item, merged genesis output, Approve, then the claimed plan item W-001. */
async function claimedPlanItem(extraMain: Record<string, string> = {}) {
  engine.clearPlanCache();
  const fake = emptyRepo();
  const env: any = { PANEL_TOKEN: "pw", ADMIN_TOKEN: ADMIN, ALLOWED_REPOS: REPO, DEFAULT_REPO: REPO, GITHUB_TOKEN: "x" };
  let n = 0;
  const opts: engine.EngineOptions = { mainBranch: "main", historyPages: 5, now: () => fake.clock, sleep: async (ms) => fake.tick(ms), uuid: () => `u${++n}` };
  const h = toolHandlers(env, opts, () => fake, { name: "alice", repos: [REPO] });

  const claim = await h.next_work({});
  assert.ok(claim.startsWith("CLAIMED I-001 base="), claim);
  const base = /base=([0-9a-f]+)/.exec(claim)![1];
  const ops = Object.entries(OUTPUT).map(([path, content]) => ({ path, content }));
  assert.ok((await h.apply_changes({ cell_id: "I-001", base, message: "genesis", next: "submit", ops })).startsWith("ok "));
  assert.match(await h.submit_cell({ cell_id: "I-001", summary: "s" }), /^PR #\d+ opened/);
  fake.commit("main", { ...OUTPUT, ...extraMain }, "genesis(I-001): an idea");

  const body = { repo: REPO, target: TARGET, blob: await blobSha(OUTPUT[TARGET]), verdict: "approve", admin_key: ADMIN };
  const req = new Request(`https://x.test${PATH}`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: `${COOKIE}=${await makeSession(env)}` },
    body: JSON.stringify(body),
  });
  const res = (await handleOwnerRoute(req, env, PATH, { api: fake, opts: engineOptions(env) }))!;
  assert.equal(res.status, 200, await res.text());

  engine.clearPlanCache();
  const plan = await h.next_work({});
  assert.ok(plan.startsWith("CLAIMED W-001 base="), plan);
  assert.ok(plan.includes("plans/W-001.yaml"), plan);
  return { fake, h, base: /base=([0-9a-f]+)/.exec(plan)![1] };
}

test("claimed plan item W-001 is written, submitted and accepted by the plan validator", async () => {
  const { fake, h, base } = await claimedPlanItem();
  const wrote = await h.apply_changes({ cell_id: "W-001", base, message: "plan", next: "submit", ops: [{ path: "plans/W-001.yaml", content: planText(["I-001"]) }] });
  assert.ok(wrote.startsWith("ok "), wrote);
  const submitted = await h.submit_cell({ cell_id: "W-001", summary: "first plan" });
  assert.match(submitted, /^PR #\d+ opened/, submitted);
  assert.equal((await fake.findPr(REPO, "plan/W-001"))?.state, "open");
});

test("a plan whose assumes names an unaccepted artifact is refused", async () => {
  // decisions/D-001.md is merged but has no approval, so it is a proposal, not an accepted artifact.
  const proposal = { "decisions/D-001.md": "---\nid: D-001\nkind: decision\ntitle: Unapproved\n---\nrule: not settled\n" };
  const { fake, h, base } = await claimedPlanItem(proposal);
  const wrote = await h.apply_changes({ cell_id: "W-001", base, message: "plan", next: "submit", ops: [{ path: "plans/W-001.yaml", content: planText(["I-001", "D-001"]) }] });
  assert.ok(wrote.startsWith("ok "), wrote);
  const submitted = await h.submit_cell({ cell_id: "W-001", summary: "assumes a proposal" });
  assert.match(submitted, /^REJECTED/, submitted);
  assert.ok(submitted.includes("D-001"), submitted);
  assert.equal(await fake.findPr(REPO, "plan/W-001"), null);
});
