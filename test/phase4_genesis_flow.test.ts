// Phase 4 flow (cell C-187), proven with fakes.
// empty repository -> genesis item -> genesis gate passes -> Approve accepts the intent -> next_work offers a plan item.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { staticCheckAny } from "../engine/plan_gate.ts";
import { blobSha, parseApproval } from "../src/approvals.ts";
import * as engine from "../src/engine.ts";
import { COOKIE, makeSession } from "../src/panel/auth.ts";
import { handleOwnerRoute } from "../src/panel/owner_routes.ts";
import { engineOptions, toolHandlers } from "../src/tools.ts";
import { FakeGitHub } from "./fakegh.ts";

const REPO = "o/r";
const ADMIN = "k3y-Zq9-unique-admin-secret";
const PATH = "/panel/api/approvals";
const BRANCH = "genesis/I-001";
const BLUEPRINT = "project: demo\nlease_minutes: 60\ncontext:\n  - docs/charter.md\n  - docs/glossary.md\ncontext_budget_kb: 8\n";
const FILES: Record<string, string> = {
  "intents/I-001.md": "---\nid: I-001\nkind: intent\ntitle: An idea\n---\nThe owner's words.\n",
  "docs/charter.md": "# Charter\nPurpose, users, constraints, non-goals, success test.\n",
  "docs/glossary.md": "# Glossary\nIdea: the thing to build.\n",
};

class Fake extends FakeGitHub {
  async listTree(_repo: string, ref: string): Promise<any> {
    const head = this.refs.get(ref)!;
    const treeOid = this.commits.get(head)!.tree;
    const entries = [];
    for (const [path, c] of Object.entries(this.trees.get(treeOid)!)) entries.push({ path, sha: await blobSha(c), type: "blob" });
    return { head, treeOid, entries };
  }
}

const dirs: string[] = [];
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

/** Runs the gate on a real git checkout: main holds the blueprint, the genesis branch adds the files. */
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
  git("checkout", "-q", "-b", BRANCH);
  put(work, files);
  git("add", "-A");
  git("commit", "-q", "-m", "pr");
  return staticCheckAny(trusted, work, BRANCH, "genesis(I-001): an idea", "main", false);
}

test("empty repository -> genesis -> gate -> Approve -> plan item", async () => {
  engine.clearPlanCache();
  const fake = new Fake();
  fake.commit("main", { "blueprint.yaml": BLUEPRINT }, "install");
  const kv = new Map<string, string>();
  const env: any = {
    PANEL_TOKEN: "pw", ADMIN_TOKEN: ADMIN, ALLOWED_REPOS: REPO, DEFAULT_REPO: REPO, GITHUB_TOKEN: "x",
    OAUTH_KV: { get: async (k: string) => kv.get(k) ?? null, put: async (k: string, v: string) => void kv.set(k, v), delete: async (k: string) => void kv.delete(k) },
  };
  let n = 0;
  const opts: engine.EngineOptions = { mainBranch: "main", historyPages: 5, now: () => fake.clock, sleep: async (ms) => fake.tick(ms), uuid: () => `u${++n}` };
  const h = toolHandlers(env, opts, () => fake, { name: "alice", repos: [REPO] });

  // 1. the empty repository gets a genesis item
  const claimed = await h.next_work({});
  assert.ok(claimed.startsWith("CLAIMED I-001 base="), claimed);
  const base = /base=([0-9a-f]+)/.exec(claimed)![1];

  // 2. its output is written, passes the genesis gate and is submitted
  const ops = Object.entries(FILES).map(([path, content]) => ({ path, content }));
  const wrote = await h.apply_changes({ cell_id: "I-001", base, message: "m", next: "submit", ops });
  assert.ok(wrote.startsWith("ok "), wrote);
  const g = gate(FILES);
  assert.deepEqual(g.problems, []);
  assert.match(await h.submit_cell({ cell_id: "I-001", summary: "s" }), /^PR #\d+ opened/);

  // the merge CI would do
  fake.commit("main", FILES, "genesis(I-001): an idea");
  fake.refs.delete(BRANCH);

  // 3. Approve accepts the intent
  const body = { repo: REPO, target: "intents/I-001.md", blob: await blobSha(FILES["intents/I-001.md"]!), verdict: "approve", admin_key: ADMIN };
  const req = new Request(`https://x.test${PATH}`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: `${COOKIE}=${await makeSession(env)}` },
    body: JSON.stringify(body),
  });
  const res = (await handleOwnerRoute(req, env, PATH, { api: fake, opts: engineOptions(env) }))!;
  assert.equal(res.status, 200, await res.text());
  const record = parseApproval(fake.file("main", "approvals/A-0001.yaml") ?? "").approval;
  assert.equal(record?.kind, "intent");
  assert.equal(record?.verdict, "approve");

  // 4. next_work now offers a plan item
  engine.clearPlanCache();
  const next = await h.next_work({});
  assert.ok(next.startsWith("CLAIMED W-001 base="), next);
});
