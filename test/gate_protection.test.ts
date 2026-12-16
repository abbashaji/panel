// The gate protects approved paths and approvals/ (design-brief 4.3 and 6). Real temporary repositories.
import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { staticCheck } from "../engine/gate_core.ts";
import { git } from "../engine/io.ts";

const CELL = `id: C-001
title: test cell
goal: change docs
read: []
allowed_paths:
  - docs/a.md
  - docs/b.md
  - docs/free.md
  - docs/new.md
  - docs/é.md
  - approvals/**
outputs:
  - docs/free.md
acceptance:
  - cmd: "true"
after: []
`;

function record(id: string, target: string, verdict = "approve"): string {
  // The blob never matches the file: every record here is stale.
  return `id: ${id}\ntarget: ${target}\nblob: "${"0".repeat(40)}"\nkind: design\nverdict: ${verdict}\nby: owner\nat: "2026-12-01T10:00:00Z"\n`;
}

function write(root: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text, "utf8");
  }
}

/** Problems of a preflight-free check: base files on main (also the trusted side), then change() on the cell branch. */
function check(t: TestContext, base: Record<string, string>, change: (work: string) => void): string[] {
  const dir = mkdtempSync(join(tmpdir(), "gate-protect-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const trusted = join(dir, "trusted");
  const work = join(dir, "work");
  write(trusted, { "cells/C-001.yaml": CELL, ...base });
  write(work, { "docs/a.md": "a\n", "docs/free.md": "free\n", ...base });
  const run = (...args: string[]) =>
    git(work, ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args]);
  run("init", "-q");
  run("add", "-A");
  run("commit", "-q", "-m", "base");
  run("branch", "-q", "base");
  run("checkout", "-q", "-b", "cell/C-001");
  change(work);
  run("add", "-A");
  run("commit", "-q", "-m", "work");
  return staticCheck(trusted, work, "cell/C-001", "cell(C-001): x", "base").problems;
}

const APPROVED = { "approvals/A-0001.yaml": record("A-0001", "docs/a.md") };
const CHANGED = "approved file changed: docs/a.md (approval A-0001)";

test("changing an approved path fails, and a stale approval still protects", (t) => {
  assert.deepEqual(check(t, APPROVED, (w) => write(w, { "docs/a.md": "new\n" })), [CHANGED]);
});

test("deleting or renaming an approved path fails", (t) => {
  assert.deepEqual(check(t, APPROVED, (w) => rmSync(join(w, "docs/a.md"))), [CHANGED]);
  assert.deepEqual(check(t, APPROVED, (w) => renameSync(join(w, "docs/a.md"), join(w, "docs/b.md"))), [CHANGED]);
});

test("adding an approved path that is absent fails", (t) => {
  const base = { "approvals/A-0002.yaml": record("A-0002", "docs/new.md") };
  assert.deepEqual(check(t, base, (w) => write(w, { "docs/new.md": "x\n" })), [
    "approved file changed: docs/new.md (approval A-0002)",
  ]);
});

test("a non-ASCII approved path is protected", (t) => {
  const base = { "docs/é.md": "e\n", "approvals/A-0003.yaml": record("A-0003", "docs/é.md") };
  const problems = check(t, base, (w) => write(w, { "docs/é.md": "new\n" }));
  assert.ok(problems.includes("approved file changed: docs/é.md (approval A-0003)"), problems.join("\n"));
});

test("touching approvals/ fails", (t) => {
  const owner = "approval records are owner-only: approvals/";
  assert.deepEqual(check(t, APPROVED, (w) => write(w, { "approvals/A-0009.yaml": record("A-0009", "docs/x.md") })), [
    `${owner}A-0009.yaml`,
  ]);
  assert.deepEqual(check(t, APPROVED, (w) => rmSync(join(w, "approvals/A-0001.yaml"))), [
    `${owner}A-0001.yaml (approval A-0001)`,
  ]);
});

test("records on the work side are not read", (t) => {
  const problems = check(t, {}, (w) =>
    write(w, { "approvals/A-0001.yaml": record("A-0001", "docs/a.md"), "docs/a.md": "new\n" }),
  );
  assert.deepEqual(problems, ["approval records are owner-only: approvals/A-0001.yaml"]);
});

test("reject and change verdicts do not protect the target", (t) => {
  const base = { "approvals/A-0004.yaml": record("A-0004", "docs/a.md", "reject") };
  assert.deepEqual(check(t, base, (w) => write(w, { "docs/a.md": "new\n" })), []);
});

test("an unreadable record fails the check", (t) => {
  const problems = check(t, { "approvals/A-0005.yaml": "id: A-0005\n" }, (w) => write(w, { "docs/free.md": "n\n" }));
  assert.equal(problems.length, 1);
  assert.match(problems[0], /^invalid approval record approvals\/A-0005\.yaml: /);
});

test("without approvals/ the check behaves as before", (t) => {
  assert.deepEqual(check(t, {}, (w) => write(w, { "docs/a.md": "new\n" })), []);
});
