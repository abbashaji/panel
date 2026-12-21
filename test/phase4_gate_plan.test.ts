// Phase 4 gate half (cell C-336): runs `node engine/gate.ts` on a real git checkout of a plan/W-001 branch.
// Rules come from engine/plan_gate.ts (planCheck) and engine/gate.ts (flags, exit code). The approved intent is made
// by the same owner route call as test/phase4_plan_finish.test.ts, so no approval file format is assumed here.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { URL, fileURLToPath } from "node:url";
import { after, test } from "node:test";
import { blobSha } from "../src/approvals.ts";
import { COOKIE, makeSession } from "../src/panel/auth.ts";
import { handleOwnerRoute } from "../src/panel/owner_routes.ts";
import { engineOptions } from "../src/tools.ts";
import { FakeGitHub } from "./fakegh.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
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
const TITLE = "plan(W-001): first wave";
const PROPOSAL = { "decisions/D-001.md": "---\nid: D-001\nkind: decision\ntitle: Unapproved\n---\nrule: not settled\n" };

const dirs: string[] = [];
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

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

/** Files of main after the genesis output is merged and the owner approved the intent (approval written by the route). */
async function approvedMain(): Promise<Record<string, string>> {
  const fake = new FakeGitHub();
  fake.commit("main", { "blueprint.yaml": BLUEPRINT }, "install");
  (fake as any).listTree = async (_repo: string, ref: string) => {
    const head = fake.refs.get(ref)!;
    const treeOid = fake.commits.get(head)!.tree;
    const entries = await Promise.all(Object.entries(fake.trees.get(treeOid)!).map(async ([path, text]) => ({ path, sha: await blobSha(text), type: "blob" as const })));
    return { head, treeOid, entries };
  };
  fake.commit("main", OUTPUT, "genesis(I-001): an idea");
  const env: any = { PANEL_TOKEN: "pw", ADMIN_TOKEN: ADMIN, ALLOWED_REPOS: REPO, DEFAULT_REPO: REPO, GITHUB_TOKEN: "x" };
  const body = { repo: REPO, target: TARGET, blob: await blobSha(OUTPUT[TARGET]), verdict: "approve", admin_key: ADMIN };
  const req = new Request(`https://x.test${PATH}`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: `${COOKIE}=${await makeSession(env)}` },
    body: JSON.stringify(body),
  });
  const res = (await handleOwnerRoute(req, env, PATH, { api: fake, opts: engineOptions(env) }))!;
  assert.equal(res.status, 200, await res.text());
  const files = fake.trees.get(fake.commits.get(fake.refs.get("main")!)!.tree)!;
  assert.ok(Object.keys(files).some((p) => p.startsWith("approvals/")), "the route wrote no approval");
  return { ...files };
}

const put = (root: string, set: Record<string, string>) => {
  for (const [p, t] of Object.entries(set)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), t);
  }
};

interface Opts {
  /** extra files present on main (and so in both checkouts) */
  main?: Record<string, string>;
  /** files added or changed by the PR commit on plan/W-001 */
  pr: Record<string, string> | null;
  title?: string;
  extraArgs?: string[];
}

/** trusted = main; work = main plus branch plan/W-001 with one commit. Runs the gate command exactly as gate.ts defines it. */
async function gate(o: Opts) {
  const base = { ...(await approvedMain()), "cells/.gitkeep": "", ...(o.main ?? {}) };
  const trusted = mkdtempSync(join(tmpdir(), "p4g-trusted-"));
  const work = mkdtempSync(join(tmpdir(), "p4g-work-"));
  dirs.push(trusted, work);
  put(trusted, base);
  put(work, base);
  const git = (...a: string[]) => {
    const r = spawnSync("git", ["-C", work, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
  };
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-q", "-m", "base");
  git("checkout", "-q", "-b", "plan/W-001");
  if (o.pr) {
    put(work, o.pr);
    git("add", "-A");
    git("commit", "-q", "-m", "pr");
  }
  const args = [
    join(ROOT, "engine/gate.ts"), "--trusted", trusted, "--work", work, "--branch", "plan/W-001",
    "--title", o.title ?? TITLE, "--base-ref", "main", ...(o.extraArgs ?? []),
  ];
  const r = spawnSync(process.execPath, args, { encoding: "utf8", cwd: ROOT });
  return { status: r.status, out: `${r.stdout}\n${r.stderr}` };
}

test("a valid plans/W-001.yaml with the title 'plan(W-001): first wave' exits 0", async () => {
  const r = await gate({ pr: { "plans/W-001.yaml": planText(["I-001"]) } });
  assert.equal(r.status, 0, r.out);
});

test("the same change with a wrong title exits non-zero", async () => {
  const r = await gate({ pr: { "plans/W-001.yaml": planText(["I-001"]) }, title: "plan(W-002): first wave" });
  assert.notEqual(r.status, 0, r.out);
  assert.ok(r.out.includes("plan(W-001):"), r.out);
});

test("a plan whose assumes names an artifact with no approval exits non-zero", async () => {
  const r = await gate({ main: PROPOSAL, pr: { "plans/W-001.yaml": planText(["I-001", "D-001"]) } });
  assert.notEqual(r.status, 0, r.out);
  assert.ok(r.out.includes("D-001"), r.out);
});

test("a change to a protected path in the same PR exits non-zero", async () => {
  const r = await gate({ pr: { "plans/W-001.yaml": planText(["I-001"]), "blueprint.yaml": `${BLUEPRINT}lease_minutes_note: x\n` } });
  assert.notEqual(r.status, 0, r.out);
  assert.ok(r.out.includes("protected file changed: blueprint.yaml"), r.out);
});

test("a file other than the plan in the same PR exits non-zero", async () => {
  const r = await gate({ pr: { "plans/W-001.yaml": planText(["I-001"]), "src/extra.ts": "export {};\n" } });
  assert.notEqual(r.status, 0, r.out);
  assert.ok(r.out.includes("outside plans/W-001.yaml: src/extra.ts"), r.out);
});

test("a PR that changes no files exits non-zero", async () => {
  const r = await gate({ pr: null });
  assert.notEqual(r.status, 0, r.out);
  assert.ok(r.out.includes("PR changes no files"), r.out);
});

test("a PR that changes other files but not the plan reports the missing output", async () => {
  const r = await gate({ pr: { "docs/note.md": "x\n" } });
  assert.notEqual(r.status, 0, r.out);
  assert.ok(r.out.includes("missing output: plans/W-001.yaml"), r.out);
});

test("a plan file that does not parse exits non-zero", async () => {
  const r = await gate({ pr: { "plans/W-001.yaml": "just: a mapping\n" } });
  assert.notEqual(r.status, 0, r.out);
});

test("with --preflight the title is not checked", async () => {
  const r = await gate({ pr: { "plans/W-001.yaml": planText(["I-001"]) }, title: "anything", extraArgs: ["--preflight"] });
  assert.equal(r.status, 0, r.out);
});
