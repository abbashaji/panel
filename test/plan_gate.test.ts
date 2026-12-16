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
  ids
    .map((id) => CELL(id).trimEnd().split("\n").map((l, i) => (i === 0 ? `  - ${l}` : `    ${l}`)).join("\n") + "\n")
    .join("");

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

const OK = { "plans/W-001.yaml": PLAN(["C-002", "C-003"]) };

function approval(id: string, target: string, content: string, kind: string, by = "owner"): Files {
  const blob = gitBlobSha(Buffer.from(content));
  return {
    [`approvals/${id}.yaml`]:
      `id: ${id}\ntarget: ${target}\nblob: ${blob}\nkind: ${kind}\nverdict: approve\nby: ${by}\nat: 2026-12-11T10:02:00Z\nnote: ''\n`,
  };
}

test("a valid plan from plan/W-001 passes and has no acceptance commands", () => {
  const r = run("plan/W-001", {}, OK);
  assert.deepEqual(r.problems, []);
  assert.equal(r.cid, "W-001");
  assert.equal(r.cell, null);
});

test("the PR title must start with plan(W-NNN):, except in preflight", () => {
  assert.ok(has(run("plan/W-001", {}, OK, "cell(C-001): x").problems, /PR title must start with 'plan\(W-001\):'/));
  assert.deepEqual(run("plan/W-001", {}, OK, "wip", true).problems, []);
});

test("only plans/W-NNN.yaml may change", () => {
  const other = run("plan/W-001", {}, { ...OK, "src/x.ts": "x\n" });
  assert.ok(has(other.problems, /outside plans\/W-001\.yaml: src\/x\.ts/));
  const sibling = run("plan/W-001", {}, { ...OK, "plans/W-002.yaml": PLAN(["C-002"]) });
  assert.ok(has(sibling.problems, /outside plans\/W-001\.yaml: plans\/W-002\.yaml/));
  const wrong = run("plan/W-001", {}, { "plans/W-002.yaml": PLAN(["C-002"]) });
  assert.ok(has(wrong.problems, /outside plans\/W-001\.yaml/));
  assert.ok(has(wrong.problems, /missing output: plans\/W-001\.yaml/));
});

test("protected files, approvals/ and approved paths stay rejected", () => {
  assert.ok(has(run("plan/W-001", {}, { ...OK, "cells/C-009.yaml": CELL("C-009") }).problems, /protected file changed: cells\/C-009\.yaml/));
  assert.ok(has(run("plan/W-001", {}, { ...OK, "blueprint.yaml": "project: x\n" }).problems, /protected file changed: blueprint\.yaml/));
  const forged = approval("A-0001", "plans/W-001.yaml", OK["plans/W-001.yaml"], "plan");
  assert.ok(has(run("plan/W-001", {}, { ...OK, ...forged }).problems, /approval records are owner-only: approvals\/A-0001\.yaml/));
  const base = { "plans/W-001.yaml": PLAN(["C-002"]), ...approval("A-0001", "plans/W-001.yaml", PLAN(["C-002"]), "plan") };
  assert.ok(has(run("plan/W-001", base, OK).problems, /approved file changed: plans\/W-001\.yaml \(approval A-0001\)/));
});

test("a plan that fails parsePlan or validatePlan is rejected", () => {
  const bad = (text: string) => run("plan/W-001", {}, { "plans/W-001.yaml": text }).problems;
  assert.ok(has(bad(PLAN(["C-002"]).replace("kind: plan", "kind: cell")), /kind must be 'plan'/));
  assert.ok(has(bad(PLAN(["C-005"])), /expected id C-002/));
  assert.ok(has(bad(PLAN(["C-001"])), /already exists/));
  assert.ok(has(bad(PLAN(["C-002"], "assumes: [D-001]\n")), /assumes 'D-001', which is not accepted/));
  assert.ok(has(bad(PLAN(["C-002"]).replace(/src\/C-002\.ts/g, "tools/x.py")), /protected/));
});

test("assumes passes when the decision is accepted by an approver, fails when the file changed since", () => {
  const text = "# D-001\nrule: x\n";
  const base = { "decisions/D-001.md": text, ...approval("A-0001", "decisions/D-001.md", text, "decision") };
  const plan = { "plans/W-001.yaml": PLAN(["C-002"], "assumes: [D-001]\n") };
  assert.deepEqual(run("plan/W-001", base, plan).problems, []);
  const edited = { ...base, "decisions/D-001.md": text + "more\n" };
  assert.ok(has(run("plan/W-001", edited, plan).problems, /D-001.*not accepted/));
  const stranger = { "decisions/D-001.md": text, ...approval("A-0001", "decisions/D-001.md", text, "decision", "mallory") };
  assert.ok(has(run("plan/W-001", stranger, plan).problems, /D-001.*not accepted/));
});

test("max_wave_cells comes from the base blueprint.yaml", () => {
  const r = run("plan/W-001", { "blueprint.yaml": "project: t\nmax_wave_cells: 1\n" }, OK);
  assert.ok(has(r.problems, /2 cells exceeds max_wave_cells=1/));
});

test("cell/ branches and other branches keep their old rules", () => {
  const cell = run("cell/C-001", {}, { "plans/W-001.yaml": PLAN(["C-002"]) }, "cell(C-001): x");
  assert.ok(has(cell.problems, /outside allowed_paths: plans\/W-001\.yaml/));
  assert.equal(cell.cid, "C-001");
  assert.ok(has(run("feature/x", {}, OK).problems, /must be cell\/C-NNN/));
  assert.ok(has(run("plan/W-1", {}, OK).problems, /must be cell\/C-NNN/));
});
