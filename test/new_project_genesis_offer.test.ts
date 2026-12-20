// Cell C-327: next_work offers genesis item I-001 for a seeded, unapproved intent (New project), proven with fakes.
// Four states: seeded intent, no intent file, approved intent, merged genesis(I-001): commit.
import assert from "node:assert/strict";
import { test } from "node:test";
import { blobSha } from "../src/approvals.ts";
import * as engine from "../src/engine.ts";
import { claimGenesisWork } from "../src/next_work_genesis.ts";
import { COOKIE, makeSession } from "../src/panel/auth.ts";
import { handleOwnerRoute } from "../src/panel/owner_routes.ts";
import { engineOptions } from "../src/tools.ts";
import { FakeGitHub } from "./fakegh.ts";

const REPO = "o/r";
const ADMIN = "k3y-Zq9-unique-admin-secret";
const PATH = "/panel/api/approvals";
const TARGET = "intents/I-001.md";
const BLUEPRINT = "project: demo\nlease_minutes: 60\ncontext:\n  - docs/charter.md\n  - docs/glossary.md\ncontext_budget_kb: 8\n";
const INTENT = "---\nid: I-001\nkind: intent\ntitle: An idea\n---\n## Owner's words\nA panel for my team.\n";
const SEEDED_TEXT = "Read the owner's words in intents/I-001.md, run the interview, append it below the '## Owner's words' block and never edit that block.";
const FRONT_MATTER_TEXT = "intents/I-001.md starts with a front matter block";

/** An installed repository: blueprint.yaml, cells/ holding only .gitkeep, plus the given files in one more commit. */
function repoWith(files: Record<string, string>, message: string): FakeGitHub {
  const fake = new FakeGitHub();
  fake.commit("main", { "blueprint.yaml": BLUEPRINT }, "install");
  (fake as any).listTree = async (_repo: string, ref: string) => {
    const head = fake.refs.get(ref)!;
    const treeOid = fake.commits.get(head)!.tree;
    const entries = await Promise.all(Object.entries(fake.trees.get(treeOid)!).map(async ([path, text]) => ({ path, sha: await blobSha(text), type: "blob" as const })));
    return { head, treeOid, entries };
  };
  fake.commit("main", { "cells/.gitkeep": "", ...files }, message);
  return fake;
}

function optsOf(fake: FakeGitHub): engine.EngineOptions {
  let n = 0;
  return { mainBranch: "main", historyPages: 5, now: () => fake.clock, sleep: async (ms) => fake.tick(ms), uuid: () => `u${++n}` };
}

async function offer(fake: FakeGitHub): Promise<string | null> {
  engine.clearPlanCache();
  return claimGenesisWork({ api: fake, repo: REPO, opts: optsOf(fake), who: "alice" });
}

/** The owner clicks Approve on the intent, through the panel route. */
async function approve(fake: FakeGitHub): Promise<void> {
  const env: any = { PANEL_TOKEN: "pw", ADMIN_TOKEN: ADMIN, ALLOWED_REPOS: REPO, DEFAULT_REPO: REPO, GITHUB_TOKEN: "x" };
  const req = new Request(`https://x.test${PATH}`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: `${COOKIE}=${await makeSession(env)}` },
    body: JSON.stringify({ repo: REPO, target: TARGET, blob: await blobSha(INTENT), verdict: "approve", admin_key: ADMIN }),
  });
  const res = (await handleOwnerRoute(req, env, PATH, { api: fake, opts: engineOptions(env) }))!;
  assert.equal(res.status, 200, await res.text());
  assert.ok(fake.file("main", "approvals/A-0001.yaml"));
}

test("seeded intent, no approval, no merged genesis: I-001 is offered with the seeded instructions", async () => {
  const fake = repoWith({ [TARGET]: INTENT }, "seed the intent");
  const claim = await offer(fake);
  assert.ok(claim !== null && claim.startsWith("CLAIMED I-001 base="), String(claim));
  assert.ok(claim.includes("GENESIS I-001. Branch genesis/I-001."), claim);
  assert.ok(claim.includes(`- ${TARGET}`), claim);
  assert.ok(claim.includes(SEEDED_TEXT), claim);
  assert.ok(!claim.includes(FRONT_MATTER_TEXT), claim);
  assert.ok(await fake.branchTip(REPO, "genesis/I-001"));
});

test("no intent file: I-001 is still offered, with the front matter instructions", async () => {
  const fake = repoWith({}, "install the kit");
  const claim = await offer(fake);
  assert.ok(claim !== null && claim.startsWith("CLAIMED I-001 base="), String(claim));
  assert.ok(claim.includes(FRONT_MATTER_TEXT), claim);
  assert.ok(!claim.includes(SEEDED_TEXT), claim);
});

test("approved intent: genesis is not offered", async () => {
  const fake = repoWith({ [TARGET]: INTENT }, "seed the intent");
  await approve(fake);
  assert.equal(await offer(fake), null);
  assert.equal(await fake.branchTip(REPO, "genesis/I-001"), null);
});

test("merged genesis(I-001): commit, intent not yet approved: genesis is not offered", async () => {
  const fake = repoWith({ [TARGET]: INTENT }, "genesis(I-001): an idea");
  assert.equal(await offer(fake), null);
  assert.equal(await fake.branchTip(REPO, "genesis/I-001"), null);
});
