// Tests for the plan gate (cell C-172, decision OD-4): engine/plan_gate.ts.
//
// WORKFLOW CHANGE NEEDED FOR C-176 (owner commit; .github/** is protected, so C-172 does not edit it):
// .github/workflows/cell-gate.yml only starts the gate for PRs from cell/ branches. In the job `gate:` change
//   if: startsWith(github.head_ref, 'cell/') && github.event.pull_request.head.repo.full_name == github.repository
// to
//   if: (startsWith(github.head_ref, 'cell/') || startsWith(github.head_ref, 'plan/')) && github.event.pull_request.head.repo.full_name == github.repository
// and update the comment above it ("every PR opened from a cell/C-NNN branch") to mention plan/W-NNN.
// Not read by C-172 (outside its read list): .github/workflows/cell-checks.yml. C-176 must check that it passes
// `branch` and `title` to engine/gate.ts unchanged and has no other cell/-only condition (merge subject, labels).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { gitBlobSha, staticCheckAny } from "../engine/plan_gate.ts";

const dirs: string[] = [];
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

const CELL = (id: string, extra = "") =>
  `id: ${id}\ntitle: A cell\ngoal: Do the thing.\nread:\n  - src/a.ts\nallowed_paths:\n  - src/${id}.ts\noutputs:\n  - src/${id}.ts\nacceptance:\n  - cmd: node --version\n${extra}`;

const PLAN = (ids: string[], head = "assumes: []\n") =>
  `id: W-001\nkind: plan\nintent: I-001\ncontinues: false\n${head}cells:\n` +
  ids.map((id) => CELL(id).replace(/^/gm, "  ").replace(/^ {2}id:/, "  - id:").replace(/^ {2}(?=\S)/, "").replace(/^/, "")).join("");

type Files = Record<string, string>;

function write(root: string, files: Files): void {
  for (const [p, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), text);
  }
}

function git(root: string, ...args: string[]): void {
  const r = spawnSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
}

/** base files on main (also the trusted checkout), then branch with the PR files committed on top. */
function setup(branch: string, base: Files, pr: Files): { trusted: string; work: string } {
  const trusted = mkdtempSync(join(tmpdir(), "plan-trusted-"));
  const work = mkdtempSync(join(tmpdir(), "plan-work-"));
  dirs.push(trusted, work);
  const baseFiles = { "blueprint.yaml": "project: t\n", "cells/C-001.yaml": CELL("C-001"), ...base };
  write(trusted, baseFiles);
  write(work, baseFiles);
  git(work, "init", "-q", "-b", "main");
  git(work, "add", "-A");
  git(work, "commit", "-q", "-m", "base");
  git(work, "checkout", "-q", "-b", branch);
  write(work, pr);
  git(work, "add", "-A");
  git(work, "commit", "-q", "-m", "pr", "--allow-empty");
  return { trusted, work };
}

function run(branch: string, base: Files, pr: Files, title = "plan(W-001): first wave", preflight = false) {
  const { trusted, work } = setup(branch, base, pr);
  return staticCheckAny(trusted, work, branch, title, "main", preflight);
}

const has = (problems: string[], re: RegExp) => problems.some((p) => re.test(p));
