// A freshly installed repository has zero cells, and validate-plan runs on its first push.
// validate_graph.ts --waves must accept that and exit 0.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../engine/validate_graph.ts", import.meta.url));

function run(root: string) {
  return spawnSync(process.execPath, [script, "--root", root, "--waves"], { encoding: "utf8" });
}

function inTempRepo(setup: (root: string) => void, check: (root: string) => void) {
  const root = mkdtempSync(join(tmpdir(), "empty-graph-"));
  try {
    setup(root);
    check(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("validate_graph --waves accepts a repository with no cells/ directory", () => {
  inTempRepo(
    () => {},
    (root) => {
      const r = run(root);
      assert.equal(r.status, 0, `stdout: ${r.stdout}\nstderr: ${r.stderr}`);
    },
  );
});

test("validate_graph --waves accepts a cells/ directory holding only _TEMPLATE.yaml", () => {
  inTempRepo(
    (root) => {
      mkdirSync(join(root, "cells"));
      writeFileSync(
        join(root, "cells", "_TEMPLATE.yaml"),
        "id: C-000\ntitle: template\ngoal: |\n  Copy this file to start a cell.\n",
      );
    },
    (root) => {
      const r = run(root);
      assert.equal(r.status, 0, `stdout: ${r.stdout}\nstderr: ${r.stderr}`);
    },
  );
});

// TEMPORARY DIAGNOSTIC (remove before submit)
const DIAG = (() => {
  const root = mkdtempSync(join(tmpdir(), "empty-graph-diag-"));
  try {
    const r = run(root);
    return JSON.stringify({ s: r.status, o: (r.stdout || "").slice(0, 300), e: (r.stderr || "").slice(0, 300) });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
})();
test("DIAG", () => {
  const e = new Error("x");
  e.stack = "DIAG " + DIAG;
  throw e;
});
