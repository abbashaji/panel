// C-310: a claimed plan item (W-NNN) can be written, signalled and submitted through the tool handlers. Proven with fakes.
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
const INTENT = "intents/I-001.md";
const INTENT_TEXT = "---\nid: I-001\nkind: intent\ntitle: An idea\n---\nThe owner's words.\n";
const BLUEPRINT = "project: demo\nlease_minutes: 60\n";

const planText = (assumes: string): string =>
  [
    "id: W-001",
    "kind: plan",
    "intent: I-001",
    "continues: false",
    `assumes: ${assumes}`,
    "cells:",
    "  - id: C-001",
    "    title: First cell",
    "    goal: Do the first thing",
    "    read:",
    "      - README.md",
    "    allowed_paths:",
    "      - src/a.ts",
    "    outputs:",
    "      - src/a.ts",
    "    acceptance:",
    "      - cmd: node --test test/a.test.ts",
    "",
  ].join("\n");

/** Intent I-001 accepted on main, no cells yet: next_work claims plan item W-001. */
async function claimed() {
  engine.clearPlanCache();
  const fake = new FakeGitHub();
  fake.commit("main", { "blueprint.yaml": BLUEPRINT, [INTENT]: INTENT_TEXT }, "install");
  (fake as any).listTree = async (_repo: string, ref: string) => {
    const head = fake.refs.get(ref)!;
    const treeOid = fake.commits.get(head)!.tree;
    const entries = await Promise.all(Object.entries(fake.trees.get(treeOid)!).map(async ([path, text]) => ({ path, sha: await blobSha(text), type: "blob" as const })));
    return { head, treeOid, entries };
  };
  const env: any = { PANEL_TOKEN: "pw", ADMIN_TOKEN: ADMIN, ALLOWED_REPOS: REPO, DEFAULT_REPO: REPO, GITHUB_TOKEN: "x" };
  let n = 0;
  const opts: engine.EngineOptions = { mainBranch: "main", historyPages: 5, now: () => fake.clock, sleep: async (ms) => fake.tick(ms), uuid: () => `u${++n}` };
  const req = new Request(`https://x.test${PATH}`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: `${COOKIE}=${await makeSession(env)}` },
    body: JSON.stringify({ repo: REPO, target: INTENT, blob: await blobSha(INTENT_TEXT), verdict: "approve", admin_key: ADMIN }),
  });
  const res = (await handleOwnerRoute(req, env, PATH, { api: fake, opts: engineOptions(env) }))!;
  assert.equal(res.status, 200, await res.text());
  engine.clearPlanCache();
  const h = toolHandlers(env, opts, () => fake, { name: "alice", repos: [REPO] });
  const claim = await h.next_work({});
  assert.ok(claim.startsWith("CLAIMED W-001 base="), claim);
  return { fake, h, base: /base=([0-9a-f]+)/.exec(claim)![1] };
}

test("a claimed plan item is written, signalled, submitted and reported", async () => {
  const { h, base } = await claimed();
  const wrote = await h.apply_changes({ repo: REPO, cell_id: "W-001", base, message: "plan", next: "submit", ops: [{ path: "plans/W-001.yaml", content: planText("[I-001]") }] });
  assert.ok(wrote.startsWith("ok "), wrote);
  const next = /next base=([0-9a-f]+)/.exec(wrote)![1];
  const beat = await h.cell_signal({ repo: REPO, cell_id: "W-001", base: next, kind: "heartbeat" });
  assert.ok(beat.startsWith("ok "), beat);
  assert.match(await h.preflight({ repo: REPO, cell_id: "W-001" }), /^NOT_NEEDED W-001/);
  assert.match(await h.ci_result({ repo: REPO, cell_id: "W-001" }), /^NO_RUN W-001/);
  assert.match(await h.submit_cell({ repo: REPO, cell_id: "W-001", summary: "s" }), /^PR #\d+ opened/);
  assert.match(await h.ci_result({ repo: REPO, cell_id: "W-001" }), /^PENDING W-001/);
});

test("apply_changes refuses any path but the plan file", async () => {
  const { h, base } = await claimed();
  const out = await h.apply_changes({ repo: REPO, cell_id: "W-001", base, message: "x", next: "stop", ops: [{ path: "src/a.ts", content: "x" }] });
  assert.match(out, /^REJECTED/);
  assert.match(out, /outside allowed_paths: src\/a\.ts/);
});

test("submit_cell refuses an assumes that is not accepted", async () => {
  const { h, base } = await claimed();
  const wrote = await h.apply_changes({ repo: REPO, cell_id: "W-001", base, message: "plan", next: "submit", ops: [{ path: "plans/W-001.yaml", content: planText("[I-009]") }] });
  assert.ok(wrote.startsWith("ok "), wrote);
  const out = await h.submit_cell({ repo: REPO, cell_id: "W-001", summary: "s" });
  assert.match(out, /^REJECTED \(no pull request opened\)/);
  assert.match(out, /I-009.*not accepted/);
  assert.match(await h.ci_result({ repo: REPO, cell_id: "W-001" }), /^NO_RUN W-001/);
});

test("submit_cell refuses a plan that does not parse", async () => {
  const { h, base } = await claimed();
  await h.apply_changes({ repo: REPO, cell_id: "W-001", base, message: "plan", next: "submit", ops: [{ path: "plans/W-001.yaml", content: "id: W-001\nkind: note\n" }] });
  assert.match(await h.submit_cell({ repo: REPO, cell_id: "W-001", summary: "s" }), /^REJECTED/);
});
