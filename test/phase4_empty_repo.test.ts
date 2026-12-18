// C-313: what validate_graph.ts --waves does today in a repository with blueprint.yaml and no cell files.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { URL, fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../engine/validate_graph.ts", import.meta.url));

function run(prepare: (root: string) => void) {
  const root = mkdtempSync(join(tmpdir(), "empty-repo-"));
  try {
    writeFileSync(join(root, "blueprint.yaml"), "project: demo\n");
    prepare(root);
    const r = spawnSync(process.execPath, [script, "--root", root, "--waves"], {
      encoding: "utf8",
      env: { ...process.env, NODE_NO_WARNINGS: "1" },
    });
    return { status: r.status, stdout: r.stdout, stderr: r.stderr };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const OK = { status: 0, stdout: "OK: 0 cells, 0 warning(s)\n", stderr: "" };

test("no cells/ folder", () => {
  assert.deepEqual(run(() => {}), OK);
});

test("empty cells/ folder", () => {
  assert.deepEqual(run((root) => mkdirSync(join(root, "cells"))), OK);
});

test("cells/ holding only _TEMPLATE.yaml", () => {
  const prepare = (root: string) => {
    mkdirSync(join(root, "cells"));
    writeFileSync(join(root, "cells", "_TEMPLATE.yaml"), "id: C-000\n");
  };
  assert.deepEqual(run(prepare), OK);
});
