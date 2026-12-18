// Cell C-312: what the gate command (engine/gate.ts) does today on a genesis/ and on a plan/ branch.
// The command is run as a child process on local git fixtures. The approval record comes from the real owner route on a fake GitHub.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { URL, fileURLToPath } from "node:url";
import { blobSha } from "../src/approvals.ts";
import { COOKIE, makeSession } from "../src/panel/auth.ts";
import { handleOwnerRoute } from "../src/panel/owner_routes.ts";
import { engineOptions } from "../src/tools.ts";
import { FakeGitHub } from "./fakegh.ts";

const GATE = fileURLToPath(new URL("../engine/gate.ts", import.meta.url));
const TARGET = "intents/I-001.md";
const BLUEPRINT = "project: demo\nlease_minutes: 60\ncontext:\n  - docs/charter.md\n  - docs/glossary.md\ncontext_budget_kb: 8\n";
const OUTPUT: Record<string, string> = {
  [TARGET]: "---\nid: I-001\nkind: intent\ntitle: An idea\n---\nThe owner's words.\n",
  "docs/charter.md": "charter\n",
  "docs/glossary.md": "terms\n",
};

const dirs: string[] = [];
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

function temp(): string {
  const d = mkdtempSync(join(tmpdir(), "p4-gatecmd-"));
  dirs.push(d);
  return d;
}

function put(root: string, files: Record<string, string>): void {
  for (const [p, t] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), t);
  }
}

async function approvalRecord(): Promise<string> {
  const fake = new FakeGitHub();
  fake.commit("main", { "blueprint.yaml": BLUEPRINT, ...OUTPUT }, "install");
  (fake as any).listTree = async (_repo: string, ref: string) => {
    const head = fake.refs.get(ref)!;
    const treeOid = fake.commits.get(head)!.tree;
    const entries = await Promise.all(Object.entries(fake.trees.get(treeOid)!).map(async ([path, text]) => ({ path, sha: await blobSha(text), type: "blob" as const })));
    return { head, treeOid, entries };
  };
  const env: any = { PANEL_TOKEN: "pw", ADMIN_TOKEN: "k3y-Zq9-unique-admin-secret", ALLOWED_REPOS: "o/r", DEFAULT_REPO: "o/r", GITHUB_TOKEN: "x" };
  const path = "/panel/api/approvals";
  const req = new Request(`https://x.test${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: `${COOKIE}=${await makeSession(env)}` },
    body: JSON.stringify({ repo: "o/r", target: TARGET, blob: await blobSha(OUTPUT[TARGET]), verdict: "approve", admin_key: env.ADMIN_TOKEN }),
  });
  const res = (await handleOwnerRoute(req, env, path, { api: fake, opts: engineOptions(env) }))!;
  assert.equal(res.status, 200, await res.text());
  return fake.file("main", "approvals/A-0001.yaml")!;
}

function planText(withAcceptance: boolean): string {
  return [
    "id: W-001", "kind: plan", "intent: I-001", "continues: false", "assumes: [I-001]",
    "cells:",
    "  - id: C-001",
    "    title: Say hello",
    "    goal: Add src/hello.ts exporting hello() and a test that proves it.",
    "    read:", "      - docs/charter.md",
    "    allowed_paths:", "      - src/hello.ts", "      - test/hello.test.ts",
    "    outputs:", "      - src/hello.ts", "      - test/hello.test.ts",
    ...(withAcceptance ? ["    acceptance:", "      - cmd: node --test test/hello.test.ts"] : []),
    "",
  ].join("\n");
}

/** Runs check, aggregate (with no result files) and all --run-acceptance on one fixture PR. */
function run(branch: string, title: string, base: Record<string, string>, pr: Record<string, string>) {
  const trusted = temp();
  const work = temp();
  const out = temp();
  const git = (...a: string[]) => {
    const r = spawnSync("git", ["-C", work, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
  };
  put(trusted, base);
  put(work, base);
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-q", "-m", "base");
  git("checkout", "-q", "-b", branch);
  put(work, pr);
  git("add", "-A");
  git("commit", "-q", "-m", "pr");
  const gate = (...a: string[]) => spawnSync(process.execPath, [GATE, ...a], { encoding: "utf8" });
  const common = ["--trusted", trusted, "--work", work, "--branch", branch, "--title", title, "--base-ref", "main"];
  const checkFile = join(out, "check.json");
  const ghOut = join(out, "github-output");
  const check = gate("--mode", "check", ...common, "--check-file", checkFile, "--github-output", ghOut);
  assert.ok(existsSync(checkFile), check.stdout + check.stderr);
  const data = JSON.parse(readFileSync(checkFile, "utf8")) as { problems: string[]; cmds: string[] };
  const aggregate = gate("--mode", "aggregate", "--check-file", checkFile, "--results-dir", join(out, "none"));
  const all = gate("--mode", "all", ...common, "--run-acceptance");
  const seen = JSON.stringify({ data, check: check.stdout + check.stderr, aggregate: aggregate.stdout + aggregate.stderr, all: all.stdout + all.stderr }, null, 1);
  return { check, data, aggregate, all, seen, output: readFileSync(ghOut, "utf8") };
}

const NOTHING_TO_RUN = 'matrix={"index": []}\nrunnable=false\n';
const GENESIS_BASE = { "blueprint.yaml": BLUEPRINT };

test("genesis/I-001 titled genesis(I-001): is accepted and no command is left to run", () => {
  const r = run("genesis/I-001", "genesis(I-001): an idea", GENESIS_BASE, OUTPUT);
  assert.deepEqual(r.data.problems, [], r.seen);
  assert.deepEqual(r.data.cmds, [], r.seen);
  assert.equal(r.output, NOTHING_TO_RUN);
  assert.equal(r.check.status, 0, r.seen);
  assert.equal(r.aggregate.status, 0, r.seen);
  assert.equal(r.all.status, 0, r.seen);
});

test("control: the same genesis branch with another title is refused", () => {
  const r = run("genesis/I-001", "an idea", GENESIS_BASE, OUTPUT);
  assert.deepEqual(r.data.problems, ["PR title must start with 'genesis(I-001):'"], r.seen);
  assert.equal(r.output, NOTHING_TO_RUN);
  assert.equal(r.check.status, 0, r.seen);
  assert.equal(r.aggregate.status, 1, r.seen);
  assert.equal(r.all.status, 1, r.seen);
});

test("plan/W-001 titled plan(W-001): is refused when the repository has no cells/ directory", async () => {
  const base = { "blueprint.yaml": BLUEPRINT, ...OUTPUT, "approvals/A-0001.yaml": await approvalRecord() };
  const r = run("plan/W-001", "plan(W-001): first plan", base, { "plans/W-001.yaml": planText(true) });
  assert.equal(r.data.problems.length, 1, r.seen);
  assert.match(r.data.problems[0], /\bcells\b/, r.seen);
  assert.match(r.data.problems[0], /not found/i, r.seen);
  assert.deepEqual(r.data.cmds, [], r.seen);
  assert.equal(r.output, NOTHING_TO_RUN);
  assert.equal(r.check.status, 0, r.seen);
  assert.equal(r.aggregate.status, 1, r.seen);
  assert.equal(r.all.status, 1, r.seen);
});

test("plan/W-001 titled plan(W-001): is accepted once cells/ exists, and the planned cell's command is not run", async () => {
  const base = { "blueprint.yaml": BLUEPRINT, ...OUTPUT, "cells/.gitkeep": "", "approvals/A-0001.yaml": await approvalRecord() };
  const r = run("plan/W-001", "plan(W-001): first plan", base, { "plans/W-001.yaml": planText(true) });
  assert.deepEqual(r.data.problems, [], r.seen);
  assert.deepEqual(r.data.cmds, [], r.seen);
  assert.equal(r.output, NOTHING_TO_RUN);
  assert.equal(r.check.status, 0, r.seen);
  assert.equal(r.aggregate.status, 0, r.seen);
  assert.equal(r.all.status, 0, r.seen);
});

test("plan/W-001 titled plan(W-001): whose planned cell has no acceptance commands is refused", async () => {
  const base = { "blueprint.yaml": BLUEPRINT, ...OUTPUT, "cells/.gitkeep": "", "approvals/A-0001.yaml": await approvalRecord() };
  const r = run("plan/W-001", "plan(W-001): first plan", base, { "plans/W-001.yaml": planText(false) });
  assert.ok(r.data.problems.some((p) => /acceptance/i.test(p)), r.seen);
  assert.deepEqual(r.data.cmds, [], r.seen);
  assert.equal(r.output, NOTHING_TO_RUN);
  assert.equal(r.check.status, 0, r.seen);
  assert.equal(r.aggregate.status, 1, r.seen);
  assert.equal(r.all.status, 1, r.seen);
});
