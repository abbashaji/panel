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
  `id: W-001\nkind: plan\nintent: I-001\ncontinues: true\nassumes: ${assumes}\ncells:\n  - id: C-002\n    title: First\n    goal: Do it.\n    read: [README.md]\n    allowed_paths: [src/new.ts]\n    outputs: [src/new.ts]\n    acceptance:\n      - cmd: node --test test/new.test.ts\n`;\n\nasync function intentApproval(): Promise<string> {\n  return serialiseApproval({ id: "A-0001", target: "intents/I-001.md", blob: await blobSha(INTENT), kind: "intent", verdict: "approve", by: "owner", at: "2026-12-11T09:00:00Z", note: "" });\n}\n\nasync function repoWith(extra: Record<string, string> = {}): Promise<Fake> {\n  const fake = new Fake();\n  fake.commit("main", { "blueprint.yaml": BLUEPRINT, "cells/C-001.yaml": CELL1, "intents/I-001.md": INTENT, "approvals/A-0001.yaml": await intentApproval(), ...extra }, "setup");\n  return fake;\n}\n\nconst inbox = async (fake: Fake, states: Record<string, string>) => (await ownerViewOf(fake, REPO, "main", BLUEPRINT, states)).inbox!;\n\nasync function approve(fake: Fake, over: Record<string, unknown> = {}): Promise<{ status: number; body: any }> {\n  const b = { repo: REPO, target: TARGET, blob: await blobSha(fake.file("main", TARGET)!), verdict: "approve", admin_key: ADMIN, ...over };\n  const req = new Request(`https://x.test${PATH}`, {\n    method: "POST",\n    headers: { "content-type": "application/json", cookie: `${COOKIE}=${await makeSession(env)}` },\n    body: JSON.stringify(b),\n  });\n  const res = (await handleOwnerRoute(req, env, PATH, { api: fake, opts: engineOptions(env) }))!;\n  return { status: res.status, body: await res.json() };\n}\n\nconst dirs: string[] = [];\nafter(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));\n\n/** Runs the plan gate on a real git checkout: main holds the base files, branch plan/W-001 adds the plan. */\nfunction gate(planText: string, extraBase: Record<string, string> = {}) {\n  const trusted = mkdtempSync(join(tmpdir(), "p3-trusted-"));\n  const work = mkdtempSync(join(tmpdir(), "p3-work-"));\n  dirs.push(trusted, work);\n  const put = (root: string, files: Record<string, string>) => {\n    for (const [p, t] of Object.entries(files)) {\n      mkdirSync(dirname(join(root, p)), { recursive: true });\n      writeFileSync(join(root, p), t);\n    }\n  };\n  const git = (...a: string[]) => {\n    const r = spawnSync("git", ["-C", work, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { encoding: "utf8" });\n    assert.equal(r.status, 0, r.stderr);\n  };\n  const base = { "blueprint.yaml": "project: t\\n", "cells/C-001.yaml": CELL1, ...extraBase };\n  put(trusted, base);\n  put(work, base);\n  git("init", "-q", "-b", "main");\n  git("add", "-A");\n  git("commit", "-q", "-m", "base");\n  git("checkout", "-q", "-b", "plan/W-001");\n  put(work, { [TARGET]: planText });\n  git("add", "-A");\n  git("commit", "-q", "-m", "pr", "--allow-empty");\n  return staticCheckAny(trusted, work, "plan/W-001", "plan(W-001): first wave", "main", false);\n}\n\ntest("intent -> plan item -> gate -> Approve -> next plan due when the wave merges", async () => {\n  // 1. hand-written, accepted intent and no plan: a plan is due\n  const fake = await repoWith();\n  assert.deepEqual((await inbox(fake, { "C-001": "done" })).plan_due, [{ intent: "I-001", reason: "no_plan" }]);\n\n  // 2. the plan a fresh chat proposes passes the plan gate\n  const g = gate(plan());\n  assert.deepEqual(g.problems, []);\n  assert.equal(g.cid, "W-001");\n  fake.commit("main", { [TARGET]: plan() }, "plan(W-001): first wave");\n\n  // 3. the proposed plan waits in the inbox in full; no new plan is due yet\n  const proposed = await inbox(fake, { "C-001": "done" });\n  assert.deepEqual(proposed.artifacts!.plan[0].plan!.cells.map((c: any) => c.id), ["C-002"]);\n  assert.equal(proposed.plan_due, undefined);\n  assert.equal(fake.file("main", "cells/C-002.yaml"), undefined);\n\n  // 4. Approve publishes the cells and the record in one commit\n  const before = fake.refs.get("main");\n  const r = await approve(fake);\n  assert.equal(r.status, 200, JSON.stringify(r.body));\n  assert.ok(fake.file("main", "cells/C-002.yaml"));\n  assert.equal(parseApproval(fake.file("main", "approvals/A-0002.yaml") ?? "").approval?.kind, "plan");\n  assert.equal(fake.commits.get(fake.refs.get("main")!)!.parent, before);\n  assert.equal(fake.callCount("commitFiles"), 1);\n\n  // 5. wave still running: nothing due; wave merged: the next plan is due\n  assert.equal((await inbox(fake, { "C-001": "done" })).plan_due, undefined);\n  assert.deepEqual((await inbox(fake, { "C-001": "done", "C-002": "done" })).plan_due, [{ intent: "I-001", reason: "next_wave", after: "W-001" }]);\n});\n\ntest("a plan assuming an unaccepted decision is refused by the gate and by Approve", async () => {\n  const bad = plan("[D-009]");\n  assert.ok(gate(bad).problems.some((p) => /assumes 'D-009', which is not accepted/.test(p)));\n  const fake = await repoWith({ [TARGET]: bad });\n  const r = await approve(fake);\n  assert.equal(r.status, 422, JSON.stringify(r.body));\n  assert.equal(r.body.code, "invalid_artifact");\n  assert.equal(fake.callCount("commitFiles"), 0);\n  assert.equal(fake.file("main", "cells/C-002.yaml"), undefined);\n  assert.equal(fake.file("main", "approvals/A-0002.yaml"), undefined);\n});\n