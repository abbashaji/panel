// Phase 4 flow (cell C-301), proven with fakes.
// empty repository -> genesis item -> genesis gate -> Approve accepts the intent -> next_work offers a plan item.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { staticCheckAny } from "../engine/genesis_gate.ts";
import { blobSha, parseApproval } from "../src/approvals.ts";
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

const dirs: string[] = [];
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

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

/** Runs the genesis gate on a real git checkout: main holds the blueprint, branch genesis/I-001 adds the output. */
function gate(files: Record<string, string>) {
  const trusted = mkdtempSync(join(tmpdir(), "p4-trusted-"));
  const work = mkdtempSync(join(tmpdir(), "p4-work-"));
  dirs.push(trusted, work);
  const put = (root: string, set: Record<string, string>) => {
    for (const [p, t] of Object.entries(set)) {
      mkdirSync(dirname(join(root, p)), { recursive: true });
      writeFileSync(join(root, p), t);
    }
  };
  const git = (...a: string[]) => {
    const r = spawnSync("git", ["-C", work, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
  };
  put(trusted, { "blueprint.yaml": BLUEPRINT });
  put(work, { "blueprint.yaml": BLUEPRINT });
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-q", "-m", "base");
  git("checkout", "-q", "-b", "genesis/I-001");
  put(work, files);
  git("add", "-A");
  git("commit", "-q", "-m", "pr");
  return staticCheckAny(trusted, work, "genesis/I-001", "genesis(I-001): an idea", "main", false);
}

test("empty repository -> genesis item -> gate -> Approve -> plan item", async () => {
  engine.clearPlanCache();
  const fake = emptyRepo();
  const env: any = { PANEL_TOKEN: "pw", ADMIN_TOKEN: ADMIN, ALLOWED_REPOS: REPO, DEFAULT_REPO: REPO, GITHUB_TOKEN: "x" };
  let n = 0;
  const opts: engine.EngineOptions = { mainBranch: "main", historyPages: 5, now: () => fake.clock, sleep: async (ms) => fake.tick(ms), uuid: () => `u${++n}` };
  const h = toolHandlers(env, opts, () => fake, { name: "alice", repos: [REPO] });

  // 1. an empty repository gets a genesis item
  const claim = await h.next_work({});
  assert.ok(claim.startsWith("CLAIMED I-001 base="), claim);
  const base = /base=([0-9a-f]+)/.exec(claim)![1];
  const ops = Object.entries(OUTPUT).map(([path, content]) => ({ path, content }));
  const wrote = await h.apply_changes({ cell_id: "I-001", base, message: "genesis", next: "submit", ops });
  assert.ok(wrote.startsWith("ok "), wrote);
  assert.match(await h.submit_cell({ cell_id: "I-001", summary: "s" }), /^PR #\d+ opened/);

  // 2. its output passes the genesis gate; the merge is faked
  const g = gate(OUTPUT);
  assert.deepEqual(g.problems, []);
  assert.equal(g.cid, "I-001");
  fake.commit("main", OUTPUT, "genesis(I-001): an idea");

  // 3. Approve accepts the intent
  const body = { repo: REPO, target: TARGET, blob: await blobSha(OUTPUT[TARGET]), verdict: "approve", admin_key: ADMIN };
  const req = new Request(`https://x.test${PATH}`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: `${COOKIE}=${await makeSession(env)}` },
    body: JSON.stringify(body),
  });
  const res = (await handleOwnerRoute(req, env, PATH, { api: fake, opts: engineOptions(env) }))!;
  assert.equal(res.status, 200, await res.text());
  const record = parseApproval(fake.file("main", "approvals/A-0001.yaml") ?? "").approval;
  assert.equal(record?.target, TARGET);
  assert.equal(record?.verdict, "approve");

  // 4. the repository still has no cells; next_work offers a plan item
  engine.clearPlanCache();
  const plan = await h.next_work({});
  assert.ok(plan.startsWith("CLAIMED W-001 base="), plan);
  assert.ok(plan.includes("plans/W-001.yaml"), plan);
  assert.ok(await fake.branchTip(REPO, "plan/W-001"));
});
