// Tests for the genesis gate (cell C-183, decision OD-4): engine/genesis_gate.ts.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { staticCheckAny } from "../engine/genesis_gate.ts";
import { gitBlobSha } from "../engine/plan_gate.ts";

const dirs: string[] = [];
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

type Files = Record<string, string>;

const CONFIG = "project: t\ncontext:\n  - docs/context.md\ncontext_budget_kb: 1\n";
const INTENT = "---\nid: I-001\nkind: intent\ntitle: An intent\n---\nBuild the thing.\n";
const OK: Files = { "intents/I-001.md": INTENT, "docs/context.md": "# Context\n" };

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
function run(
  pr: Files,
  opts: { base?: Files; branch?: string; title?: string; preflight?: boolean; edit?: (work: string) => void } = {},
) {
  const { base = {}, branch = "genesis/I-001", title = "genesis(I-001): start", preflight = false } = opts;
  const trusted = mkdtempSync(join(tmpdir(), "genesis-trusted-"));
  const work = mkdtempSync(join(tmpdir(), "genesis-work-"));
  dirs.push(trusted, work);
  const baseFiles = { "blueprint.yaml": CONFIG, ...base };
  write(trusted, baseFiles);
  write(work, baseFiles);
  git(work, "init", "-q", "-b", "main");
  git(work, "add", "-A");
  git(work, "commit", "-q", "-m", "base");
  git(work, "checkout", "-q", "-b", branch);
  write(work, pr);
  opts.edit?.(work);
  git(work, "add", "-A");
  git(work, "commit", "-q", "-m", "pr", "--allow-empty");
  return staticCheckAny(trusted, work, branch, title, "main", preflight);
}

const has = (problems: string[], re: RegExp) => problems.some((p) => re.test(p));

test("a valid genesis branch passes and has no acceptance commands", () => {
  const r = run(OK);
  assert.deepEqual(r.problems, []);
  assert.equal(r.cid, "I-001");
  assert.equal(r.cell, null);
});

test("the PR title must start with genesis(I-NNN):, except in preflight", () => {
  assert.ok(has(run(OK, { title: "plan(W-001): x" }).problems, /PR title must start with 'genesis\(I-001\):'/));
  assert.deepEqual(run(OK, { title: "wip", preflight: true }).problems, []);
});

test("an empty branch fails the gate but not the preflight", () => {
  assert.ok(has(run({}).problems, /PR changes no files/));
  assert.deepEqual(run({}, { preflight: true }).problems, []);
});

test("the validator of src/genesis.ts is applied to the changed files", () => {
  assert.ok(has(run({ "docs/context.md": "x\n" }).problems, /intents\/I-001\.md: required file is missing/));
  assert.ok(has(run({ "intents/I-001.md": INTENT }).problems, /docs\/context\.md: context file is missing/));
  assert.ok(has(run({ ...OK, "docs/context.md": "x".repeat(2000) }).problems, /over the budget of 1 KB/));
  assert.ok(has(run({ ...OK, "src/x.ts": "x\n" }).problems, /src\/x\.ts: not allowed/));
  const gone = run(OK, { base: { "src/old.ts": "x\n" }, edit: (w) => rmSync(join(w, "src/old.ts")) });
  assert.ok(has(gone.problems, /src\/old\.ts: not allowed/));
});

test("protected paths are rejected", () => {
  assert.ok(has(run({ ...OK, "cells/C-009.yaml": "id: C-009\n" }).problems, /protected file changed: cells\/C-009\.yaml/));
  assert.ok(has(run({ ...OK, "blueprint.yaml": "project: x\n" }).problems, /protected file changed: blueprint\.yaml/));
});

test("approvals/ and approved files are rejected", () => {
  const record =
    `id: A-0001\ntarget: docs/context.md\nblob: ${gitBlobSha(Buffer.from("old\n"))}\nkind: decision\n` +
    "verdict: approve\nby: owner\nat: 2026-12-11T10:02:00Z\nnote: ''\n";
  const forged = run({ ...OK, "approvals/A-0001.yaml": record });
  assert.ok(has(forged.problems, /approval records are owner-only: approvals\/A-0001\.yaml/));
  const approved = run(OK, { base: { "docs/context.md": "old\n", "approvals/A-0001.yaml": record } });
  assert.ok(has(approved.problems, /approved file changed: docs\/context\.md/));
});

test("a symlink is not followed", () => {
  const r = run(
    { "intents/I-001.md": INTENT },
    {
      edit: (w) => {
        mkdirSync(join(w, "docs"), { recursive: true });
        symlinkSync("/etc/hostname", join(w, "docs/context.md"));
      },
    },
  );
  assert.ok(has(r.problems, /not a regular file: docs\/context\.md/));
});

test("a malformed genesis branch name is not treated as genesis", () => {
  const r = run(OK, { branch: "genesis/x" });
  assert.ok(r.problems.length > 0);
});
