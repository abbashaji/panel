import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { loadCells } from "../src/plan.ts";
import { MAX_SUMMARY_LINES, runCmd, staticCheck, summarize, tail, unmergedDeps } from "../engine/gate_core.ts";

function cellYaml(id: string, file: string, extra = ""): string {
  return [
    `id: ${id}`,
    `title: cell ${id}`,
    "goal: do the thing",
    `allowed_paths: [${file}]`,
    `outputs: [${file}]`,
    "acceptance:",
    "  - cmd: 'true'",
    extra,
  ].join("\n");
}

const PLAN: Record<string, string> = {
  "C-001.yaml": cellYaml("C-001", "src/a.ts"),
  "C-002.yaml": cellYaml("C-002", "src/b.ts", "after: [C-001]"),
  "C-004.yaml": cellYaml("C-004", "src/d.ts", "supersedes: [C-001]"),
};

function git(cwd: string, ...args: string[]): void {
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: "t",
    GIT_AUTHOR_EMAIL: "t@example.com",
    GIT_COMMITTER_NAME: "t",
    GIT_COMMITTER_EMAIL: "t@example.com",
  };
  const r = spawnSync("git", ["-c", "commit.gpgsign=false", ...args], { cwd, env, encoding: "utf8" });
  assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
}

/** A trusted plan checkout and a work repo: main plus one merge commit per merged id, then branch with files. */
function setup(plan: Record<string, string>, merged: string[], branch: string, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "gate-core-"));
  const trusted = join(root, "trusted");
  mkdirSync(join(trusted, "cells"), { recursive: true });
  for (const [name, text] of Object.entries(plan)) writeFileSync(join(trusted, "cells", name), text);
  const work = join(root, "work");
  mkdirSync(work);
  git(work, "init");
  git(work, "checkout", "-b", "main");
  writeFileSync(join(work, "README.md"), "x\n");
  git(work, "add", "-A");
  git(work, "commit", "-m", "init");
  for (const id of merged) git(work, "commit", "--allow-empty", "-m", `cell(${id}): done`);
  git(work, "checkout", "-b", branch);
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(dirname(join(work, f)), { recursive: true });
    writeFileSync(join(work, f), text);
  }
  if (Object.keys(files).length) {
    git(work, "add", "-A");
    git(work, "commit", "-m", "work");
  }
  return { trusted, work };
}

function check(plan: Record<string, string>, merged: string[], branch: string, files: Record<string, string>, title: string, preflight = false) {
  const { trusted, work } = setup(plan, merged, branch.replace(/^cell\//, "cell/"), files);
  return staticCheck(trusted, work, branch, title, "main", preflight);
}

test("tail keeps the last n lines of the stripped text", () => {
  const text = "\n" + Array.from({ length: 50 }, (_, i) => `l${i + 1}`).join("\n") + "\n\n";
  assert.equal(tail(text, 3), "l48\nl49\nl50");
  assert.equal(tail(text).split("\n").length, 20);
  assert.equal(tail("", 5), "");
});

test("runCmd: success returns no tail, failure the last 40 lines, timeout 124", () => {
  const cwd = tmpdir();
  assert.deepEqual(runCmd("echo fine", cwd, 5), [0, ""]);
  const [rc, out] = runCmd("echo out; echo err 1>&2; exit 3", cwd, 5);
  assert.equal(rc, 3);
  assert.equal(out, "out\n\nerr");
  const [rc2, out2] = runCmd("seq 1 100; exit 1", cwd, 5);
  assert.equal(rc2, 1);
  assert.equal(out2.split("\n").length, 40);
  assert.ok(out2.endsWith("100"));
});

test("runCmd times out", () => {
  assert.deepEqual(runCmd("sleep 3", tmpdir(), 1), [124, "timed out after 1s"]);
});

test("summarize: PASS lines", () => {
  const res = [{ index: 0, cmd: "a", rc: 0, tail: "" }];
  assert.deepEqual(summarize("C-1", [], res, 1, true), [["PASS C-1 (acceptance 1/1)"], true]);
  assert.deepEqual(summarize("C-1", [], [], 2, false), [["PASS C-1 (acceptance not run)"], true]);
});

test("summarize: at most 10 problems, acceptance not reported when problems exist", () => {
  const problems = Array.from({ length: 12 }, (_, i) => `p${i}`);
  const [lines, ok] = summarize("C-1", problems, [], 3, true);
  assert.equal(ok, false);
  assert.equal(lines.length, 11);
  assert.equal(lines[0], "FAIL C-1");
  assert.equal(lines[10], "- p9");
});

test("summarize: one failure gets a 20 line tail", () => {
  const t = Array.from({ length: 30 }, (_, i) => `t${i}`).join("\n");
  const [lines, ok] = summarize("C-1", [], [{ index: 0, cmd: "npm t", rc: 2, tail: t }], 1, true);
  assert.equal(ok, false);
  assert.equal(lines[0], "FAIL C-1");
  assert.equal(lines[1], "- acceptance failed (exit 2): npm t");
  assert.equal(lines.length, 22);
  assert.equal(lines[21], "t29");
});

test("summarize: several failures share the budget, missing commands are listed", () => {
  const t = Array.from({ length: 40 }, (_, i) => `t${i}`).join("\n");
  const failed = [0, 1, 2].map((i) => ({ index: i, cmd: `c${i}`, rc: 1, tail: t }));
  const [lines] = summarize("C-1", [], failed, 5, true);
  assert.equal(lines.length, 1 + 3 * (1 + 7) + 2);
  assert.equal(lines[lines.length - 1], "- acceptance command #4 produced no result (job crashed or was cancelled)");
  assert.equal(lines[lines.length - 2], "- acceptance command #3 produced no result (job crashed or was cancelled)");
});

test("summarize: output is capped at MAX_SUMMARY_LINES + 5 lines", () => {
  const problems = Array.from({ length: 10 }, (_, i) => `p${i}`);
  const t = Array.from({ length: 40 }, (_, i) => `t${i}`).join("\n");
  const failed = Array.from({ length: 11 }, (_, i) => ({ index: i, cmd: `c${i}`, rc: 1, tail: t }));
  const [lines, ok] = summarize("C-1", problems, failed, 11, true);
  assert.equal(ok, false);
  assert.equal(MAX_SUMMARY_LINES, 30);
  assert.equal(lines.length, 35);
});
