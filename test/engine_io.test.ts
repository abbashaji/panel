import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { changedFiles, git, mergedFromGit, readCells, readConfig } from "../engine/io.ts";
import { DEFAULT_PROTECTED, loadConfig } from "../src/plan.ts";

function tmp(): string {
  return mkdtempSync(join(tmpdir(), "engine-io-"));
}

function repo(): string {
  const dir = tmp();
  git(dir, ["init", "-q"]);
  git(dir, ["config", "user.email", "t@example.com"]);
  git(dir, ["config", "user.name", "T"]);
  git(dir, ["config", "commit.gpgsign", "false"]);
  return dir;
}

function commit(dir: string, subject: string, files: Record<string, string> = {}): void {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(dir, name, ".."), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  git(dir, ["add", "-A"]);
  git(dir, ["commit", "-q", "--allow-empty", "-m", subject]);
}

test("readConfig: missing blueprint.yaml gives the defaults", () => {
  const dir = tmp();
  try {
    const cfg = readConfig(dir);
    assert.deepEqual(cfg, loadConfig(null).cfg);
    assert.deepEqual(cfg.protected_paths, DEFAULT_PROTECTED);
    assert.deepEqual(cfg.owners, {});
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("readConfig: reads known keys, ignores unknown ones, appends protected_paths", () => {
  const dir = tmp();
  try {
    writeFileSync(join(dir, "blueprint.yaml"), "project: demo\nacceptance_timeout_s: 5\nbogus: 1\nprotected_paths:\n  - docs/**\n");
    const cfg = readConfig(dir) as unknown as Record<string, unknown>;
    assert.equal(cfg.project, "demo");
    assert.equal(cfg.acceptance_timeout_s, 5);
    assert.equal("bogus" in cfg, false);
    assert.deepEqual(cfg.protected_paths, [...DEFAULT_PROTECTED, "docs/**"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("readConfig: invalid yaml does not throw and falls back to the defaults", () => {
  const dir = tmp();
  try {
    writeFileSync(join(dir, "blueprint.yaml"), "a: [1, 2\n");
    assert.deepEqual(readConfig(dir), loadConfig(null).cfg);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("readCells: missing directory is reported, not thrown", () => {
  const dir = tmp();
  try {
    const r = readCells(join(dir, "cells"));
    assert.deepEqual(r.cells, {});
    assert.equal(r.errors.length, 1);
    assert.ok(r.errors[0].endsWith("cells: cells directory not found"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("readCells: loads C-*.yaml, reports yaml errors and bad shapes, skips other files", () => {
  const dir = tmp();
  try {
    const cd = join(dir, "cells");
    mkdirSync(cd);
    writeFileSync(join(cd, "C-002.yaml"), "id: C-002\ntitle: two\n");
    writeFileSync(join(cd, "C-001.yaml"), "id: C-001\ntitle: one\n");
    writeFileSync(join(cd, "C-003.yaml"), "id: [oops\n");
    writeFileSync(join(cd, "C-004.yaml"), "- just\n- a list\n");
    writeFileSync(join(cd, "C-005.yaml"), "id: C-999\ntitle: wrong id\n");
    writeFileSync(join(cd, "notes.yaml"), "id: X\n");
    writeFileSync(join(cd, "C-006.txt"), "id: C-006\n");
    const r = readCells(cd);
    assert.deepEqual(Object.keys(r.cells), ["C-001", "C-002", "C-005"]);
    assert.equal(r.cells["C-005"].id, "C-005");
    assert.equal(r.errors.length, 3);
    assert.ok(r.errors.some((e) => e.startsWith("C-003.yaml: invalid YAML (")));
    assert.ok(r.errors.includes("C-004.yaml: must be a mapping"));
    assert.ok(r.errors.includes("C-005.yaml: id 'C-999' must equal file name 'C-005'"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("git: returns stdout, throws with stderr when checked, tolerates failure when not", () => {
  const dir = repo();
  try {
    commit(dir, "first", { "a.txt": "a\n" });
    assert.equal(git(dir, ["log", "--format=%s"]).trim(), "first");
    assert.throws(() => git(dir, ["rev-parse", "no-such-ref"]), /git rev-parse no-such-ref failed: .+/);
    assert.equal(git(dir, ["rev-parse", "--verify", "-q", "no-such-ref"], false), "");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("mergedFromGit: only cell(C-NNN): subjects count, each cell once", () => {
  const dir = repo();
  try {
    commit(dir, "init");
    commit(dir, "cell(C-001): first part");
    commit(dir, "cell(C-001): second part");
    commit(dir, "fix: unrelated");
    commit(dir, "cell C-004 missing parens");
    commit(dir, "Merge of cell(C-005) in the middle");
    commit(dir, "cell(C-002): other");
    commit(dir, "cell(C-1234): long id");
    assert.deepEqual([...mergedFromGit(dir, "HEAD")].sort(), ["C-001", "C-002", "C-1234"]);
    assert.equal(mergedFromGit(dir, "HEAD").size, 3);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("mergedFromGit: an unknown ref throws", () => {
  const dir = repo();
  try {
    commit(dir, "cell(C-001): x");
    assert.throws(() => mergedFromGit(dir, "no-such-ref"), /failed/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("changedFiles: files changed since the base, renames as delete plus add", () => {
  const dir = repo();
  try {
    commit(dir, "cell(C-001): base", { "keep.txt": "k\n", "old.txt": "same content\nline2\nline3\n" });
    git(dir, ["tag", "base"]);
    git(dir, ["mv", "old.txt", "new.txt"]);
    commit(dir, "cell(C-002): work", { "src/a.ts": "x\n", "keep.txt": "changed\n" });
    assert.deepEqual(changedFiles(dir, "base"), ["keep.txt", "new.txt", "old.txt", "src/a.ts"]);
    assert.deepEqual(changedFiles(dir, "HEAD"), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
