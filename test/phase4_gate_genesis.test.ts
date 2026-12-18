// Runs the gate command itself against temporary git repositories holding a genesis/I-NNN branch.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { URL, fileURLToPath } from "node:url";

const GATE = fileURLToPath(new URL("../engine/gate.ts", import.meta.url));
const BRANCH = "genesis/I-001";
const TITLE = "genesis(I-001): first intent";
const VALID: Record<string, string> = {
  "intents/I-001.md": "---\nid: I-001\nkind: intent\ntitle: Test project\n---\nProblem, outcome, users and constraints.\n",
  "docs/charter.md": "# Charter\nWhat the project is for.\n",
};

const temps: string[] = [];
after(() => {
  for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]): void {
  const config = ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false"];
  execFileSync("git", [...config, ...args], { cwd, stdio: "pipe" });
}

function write(root: string, files: Record<string, string>): void {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content, "utf8");
  }
}

/** A trusted checkout of main and a work checkout with the given files committed on the genesis branch. */
function repos(files: Record<string, string>): { root: string; trusted: string; work: string } {
  const root = mkdtempSync(join(tmpdir(), "gate-genesis-"));
  temps.push(root);
  const work = join(root, "work");
  const trusted = join(root, "trusted");
  write(work, { "blueprint.yaml": "context:\n  - docs/charter.md\ncontext_budget_kb: 8\n" });
  git(work, "init", "-q");
  git(work, "symbolic-ref", "HEAD", "refs/heads/main");
  git(work, "add", "-A");
  git(work, "commit", "-qm", "base");
  git(root, "clone", "-q", work, trusted);
  git(work, "checkout", "-qb", BRANCH);
  write(work, files);
  git(work, "add", "-A");
  git(work, "commit", "-qm", "genesis");
  return { root, trusted, work };
}

function gate(files: Record<string, string>, title: string, extra: string[] = []): { status: number | null; out: string } {
  const { trusted, work } = repos(files);
  const args = [GATE, "--trusted", trusted, "--work", work, "--branch", BRANCH, "--title", title, "--base-ref", "main"];
  const r = spawnSync(process.execPath, [...args, ...extra], { encoding: "utf8" });
  return { status: r.status, out: r.stdout + r.stderr };
}

test("a valid genesis PR passes", () => {
  const r = gate(VALID, TITLE, ["--run-acceptance"]);
  assert.equal(r.status, 0, r.out);
});

test("a valid genesis PR passes the check and aggregate steps used by CI", () => {
  const { root, trusted, work } = repos(VALID);
  const checkFile = join(root, "check.json");
  const run = (args: string[]) => spawnSync(process.execPath, [GATE, ...args], { encoding: "utf8" });
  const check = run([
    "--mode", "check", "--trusted", trusted, "--work", work, "--branch", BRANCH, "--title", TITLE,
    "--base-ref", "main", "--check-file", checkFile,
  ]);
  assert.equal(check.status, 0, check.stdout + check.stderr);
  const verdict = run(["--mode", "aggregate", "--check-file", checkFile]);
  assert.equal(verdict.status, 0, verdict.stdout + verdict.stderr);
});

test("a genesis PR with the wrong title fails", () => {
  const r = gate(VALID, "cell(C-001): first intent", ["--run-acceptance"]);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /PR title must start with 'genesis\(I-001\):'/);
});

test("a path outside the genesis allowance fails", () => {
  const r = gate({ ...VALID, "src/extra.ts": "export const x = 1;\n" }, TITLE, ["--run-acceptance"]);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /src\/extra\.ts: not allowed in a genesis item/);
});
