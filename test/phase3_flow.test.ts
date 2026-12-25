// Phase 3 flow (cell C-176): design brief section 8, phase 3 'Done when', proven with fakes.
// intent -> plan item (plan_due) -> plan gate passes -> Approve publishes -> next plan due at wave merge -> unaccepted assumption refused.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { staticCheckAny } from "../engine/plan_gate.ts";
import { blobSha, parseApproval, serialiseApproval } from "../src/approvals.ts";
import { KIT_FILES } from "../src/kit.ts";
import { COOKIE, makeSession } from "../src/panel/auth.ts";
import { handleOwnerRoute } from "../src/panel/owner_routes.ts";
import { ownerViewOf } from "../src/panel/owner_view.ts";
import { engineOptions } from "../src/tools.ts";
import { FakeGitHub } from "./fakegh.ts";

const REPO = "o/r";
const ADMIN = "k3y-Zq9-unique-admin-secret";
const PATH = "/panel/api/approvals";
const TARGET = "plans/W-001.yaml";
const env: any = { PANEL_TOKEN: "pw", ADMIN_TOKEN: ADMIN, ALLOWED_REPOS: REPO, GITHUB_TOKEN: "x" };
const BLUEPRINT = KIT_FILES["blueprint.yaml"] as string;

class Fake extends FakeGitHub {
  async listTree(_repo: string, ref: string): Promise<any> {
    const head = this.refs.get(ref)!;
    const files = this.trees.get(this.commits.get(head)!.tree)!;
    const entries = [];
    for (const [path, c] of Object.entries(files)) entries.push({ path, sha: await blobSha(c), type: "blob" });
    return { head, entries };
  }
}

const CELL1 = "id: C-001\ntitle: Cell C-001\ngoal: |\n  Do C-001.\nallowed_paths:\n  - src/f001.ts\noutputs:\n  - src/f001.ts\nacceptance:\n  - cmd: node --test test/f.test.ts\n";
const INTENT = "---\nid: I-001\nkind: intent\ntitle: A thing\n---\nDo a thing.\n";
const plan = (assumes = "[]") =>
  `id: W-001\nkind: plan\nintent: I-001\ncontinues: true\nassumes: ${assumes}\ncells:\n  - id: C-002\n    title: First\n    goal: Do it.\n    read: [README.md]\n    allowed_paths: [src/new.ts]\n    outputs: [src/new.ts]\n    acceptance:\n      - cmd: node --test test/new.test.ts\n`;

async function intentApproval(): Promise<string> {
  return serialiseApproval({ id: "A-0001", target: "intents/I-001.md", blob: await blobSha(INTENT), kind: "intent", verdict: "approve", by: "owner", at: "2026-12-11T09:00:00Z", note: "" });
}

async function repoWith(extra: Record<string, string> = {}): Promise<Fake> {
  const fake = new Fake();
  fake.commit("main", { "blueprint.yaml": BLUEPRINT, "cells/C-001.yaml": CELL1, "intents/I-001.md": INTENT, "approvals/A-0001.yaml": await intentApproval(), ...extra }, "setup");
  return fake;
}

const inbox = async (fake: Fake, states: Record<string, string>): Promise<any> => (await ownerViewOf(fake, REPO, "main", BLUEPRINT, states)).inbox;

async function approve(fake: Fake): Promise<{ status: number; body: any }> {
  const b = { repo: REPO, target: TARGET, blob: await blobSha(fake.file("main", TARGET)!), verdict: "approve", admin_key: ADMIN };
  const req = new Request(`https://x.test${PATH}`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: `${COOKIE}=${await makeSession(env)}` },
    body: JSON.stringify(b),
  });
  const res = (await handleOwnerRoute(req, env, PATH, { api: fake, opts: engineOptions(env) }))!;
  return { status: res.status, body: await res.json() };
}

const dirs: string[] = [];
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

/** Runs the plan gate on a real git checkout: main holds the base files, branch plan/W-001 adds the plan. */
function gate(planText: string) {
  const trusted = mkdtempSync(join(tmpdir(), "p3-trusted-"));
  const work = mkdtempSync(join(tmpdir(), "p3-work-"));
  dirs.push(trusted, work);
  const put = (root: string, files: Record<string, string>) => {
    for (const [p, t] of Object.entries(files)) {
      mkdirSync(dirname(join(root, p)), { recursive: true });
      writeFileSync(join(root, p), t);
    }
  };
  const git = (...a: string[]) => {
    const r = spawnSync("git", ["-C", work, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
  };
  const base = { "blueprint.yaml": "project: t\n", "cells/C-001.yaml": CELL1 };
  put(trusted, base);
  put(work, base);
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-q", "-m", "base");
  git("checkout", "-q", "-b", "plan/W-001");
  put(work, { [TARGET]: planText });
  git("add", "-A");
  git("commit", "-q", "-m", "pr", "--allow-empty");
  return staticCheckAny(trusted, work, "plan/W-001", "plan(W-001): first wave", "main", false);
}

test("intent -> plan item -> gate -> Approve -> next plan due when the wave merges", async () => {
  // 1. hand-written, accepted intent and no plan: a plan is due
  const fake = await repoWith();
  assert.deepEqual((await inbox(fake, { "C-001": "done" })).plan_due, [{ intent: "I-001", reason: "no_plan", plan: "W-001" }]);

  // 2. the plan a fresh chat proposes passes the plan gate
  const g = gate(plan());
  assert.deepEqual(g.problems, []);
  assert.equal(g.cid, "W-001");
  fake.commit("main", { [TARGET]: plan() }, "plan(W-001): first wave");

  // 3. the proposed plan waits in the inbox in full; no new plan is due yet
  const proposed = await inbox(fake, { "C-001": "done" });
  assert.deepEqual(proposed.artifacts!.plan[0].plan!.cells.map((c: any) => c.id), ["C-002"]);
  assert.equal(proposed.plan_due, undefined);
  assert.equal(fake.file("main", "cells/C-002.yaml"), undefined);

  // 4. Approve publishes the cells and the record in one commit
  const before = fake.refs.get("main");
  const r = await approve(fake);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(fake.file("main", "cells/C-002.yaml"));
  assert.equal(parseApproval(fake.file("main", "approvals/A-0002.yaml") ?? "").approval?.kind, "plan");
  assert.equal(fake.commits.get(fake.refs.get("main")!)!.parent, before);
  assert.equal(fake.callCount("commitFiles"), 1);

  // 5. wave still running: nothing due; wave merged: the next plan is due
  assert.equal((await inbox(fake, { "C-001": "done" }))?.plan_due, undefined);
  assert.deepEqual((await inbox(fake, { "C-001": "done", "C-002": "done" }))?.plan_due, [{ intent: "I-001", reason: "next_wave", after: "W-001", plan: "W-002" }]);
});

test("a plan assuming an unaccepted decision is refused by the gate and by Approve", async () => {
  const bad = plan("[D-009]");
  assert.ok(gate(bad).problems.some((p) => /assumes 'D-009', which is not accepted/.test(p)));
  const fake = await repoWith({ [TARGET]: bad });
  const r = await approve(fake);
  assert.equal(r.status, 422, JSON.stringify(r.body));
  assert.equal(r.body.code, "invalid_artifact");
  assert.equal(fake.callCount("commitFiles"), 0);
  assert.equal(fake.file("main", "cells/C-002.yaml"), undefined);
  assert.equal(fake.file("main", "approvals/A-0002.yaml"), undefined);
});
