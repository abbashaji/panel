// Phase 4 (cell C-335): the gate COMMAND (node engine/gate.ts) run on a genesis/I-001 branch.
// test/phase4_genesis_flow.test.ts calls the engine function directly; this file runs the command and checks
// exit code and printed verdict (PASS/FAIL line plus '- problem' lines).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, test } from "node:test";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const GATE = join(ROOT, "engine", "gate.ts");
const BLUEPRINT =
  "project: demo\nmain_branch: main\ncontext:\n  - docs/charter.md\n  - docs/glossary.md\ncontext_budget_kb: 8\n";
const INTENT = "---\nid: I-001\nkind: intent\ntitle: An idea\n---\nThe owner's words.\n";
const VALID: Record<string, string> = {
  "intents/I-001.md": INTENT,
  "docs/charter.md": "charter\n",
  "docs/glossary.md": "terms\n",
};
const GOOD_TITLE = "genesis(I-001): first intent";

const dirs: string[] = [];
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

function put(root: string, files: Record<string, string>): void {
  for (const [p, t] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), t);
  }
}

function git(root: string, ...args: string[]): void {
  const r = spawnSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
}

/** Builds trusted (the base) and work (base commit on main, then branch genesis/I-001 with `change`) and runs the command. */
function runGate(change: Record<string, string>, title: string) {
  const trusted = mkdtempSync(join(tmpdir(), "p4gc-trusted-"));
  const work = mkdtempSync(join(tmpdir(), "p4gc-work-"));
  dirs.push(trusted, work);
  const base = { "blueprint.yaml": BLUEPRINT, "cells/.gitkeep": "" };
  for (const root of [trusted, work]) {
    put(root, base);
    git(root, "init", "-q", "-b", "main");
    git(root, "add", "-A");
    git(root, "commit", "-q", "-m", "base");
  }
  git(work, "checkout", "-q", "-b", "genesis/I-001");
  put(work, change);
  if (Object.keys(change).length) {
    git(work, "add", "-A");
    git(work, "commit", "-q", "-m", "pr");
  } else {
    git(work, "commit", "-q", "--allow-empty", "-m", "pr");
  }
  const r = spawnSync(
    process.execPath,
    [GATE, "--trusted", trusted, "--work", work, "--branch", "genesis/I-001", "--title", title, "--base-ref", "main"],
    { encoding: "utf8" },
  );
  return { status: r.status, out: `${r.stdout ?? ""}`, err: `${r.stderr ?? ""}` };
}

test("valid genesis change exits 0 and prints PASS", () => {
  const r = runGate(VALID, GOOD_TITLE);
  assert.equal(r.status, 0, r.out + r.err);
  assert.match(r.out, /^PASS I-001/);
});

test("wrong title exits non-zero", () => {
  const r = runGate(VALID, "cell(C-001): x");
  assert.notEqual(r.status, 0, r.out + r.err);
  assert.match(r.out, /^FAIL I-001/);
  assert.ok(r.out.includes("PR title must start with 'genesis(I-001):'"), r.out);
});

test("a changed file that is neither the intent nor a context file exits non-zero", () => {
  const r = runGate({ ...VALID, "notes/extra.md": "stray\n" }, GOOD_TITLE);
  assert.notEqual(r.status, 0, r.out + r.err);
  assert.match(r.out, /^FAIL I-001/);
  assert.ok(r.out.includes("notes/extra.md: not allowed in a genesis item"), r.out);
});

test("a missing context file exits non-zero", () => {
  const { "docs/glossary.md": _omit, ...partial } = VALID;
  const r = runGate(partial, GOOD_TITLE);
  assert.notEqual(r.status, 0, r.out + r.err);
  assert.match(r.out, /^FAIL I-001/);
  assert.ok(r.out.includes("docs/glossary.md: context file is missing"), r.out);
});

test("a change to a protected path (blueprint.yaml) exits non-zero", () => {
  const r = runGate({ ...VALID, "blueprint.yaml": BLUEPRINT + "# changed\n" }, GOOD_TITLE);
  assert.notEqual(r.status, 0, r.out + r.err);
  assert.match(r.out, /^FAIL I-001/);
  assert.ok(r.out.includes("protected file changed: blueprint.yaml"), r.out);
});

test("a PR that changes no files exits non-zero", () => {
  const r = runGate({}, GOOD_TITLE);
  assert.notEqual(r.status, 0, r.out + r.err);
  assert.match(r.out, /^FAIL I-001/);
  assert.ok(r.out.includes("PR changes no files"), r.out);
});
