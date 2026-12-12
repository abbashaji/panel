import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../engine/validate_graph.ts", import.meta.url));
const REPO = fileURLToPath(new URL("..", import.meta.url));

function cell(id: string, path: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    title: id,
    goal: "do it",
    allowed_paths: [path],
    outputs: [path],
    acceptance: [{ cmd: "true" }],
    ...extra,
  };
}

/** A temporary repository root holding the cells (JSON is valid YAML). */
function plan(t: TestContext, cells: Record<string, unknown>[]): string {
  const root = mkdtempSync(join(tmpdir(), "validate-graph-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "cells"));
  for (const c of cells) writeFileSync(join(root, "cells", `${c.id}.yaml`), JSON.stringify(c));
  return root;
}

function run(args: string[], cwd?: string): { status: number | null; out: string } {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: "utf8" });
  return { status: r.status, out: r.stdout };
}

const valid = () => [
  cell("C-001", "app/a.ts"),
  cell("C-002", "app/b.ts"),
  cell("C-003", "app/c.ts", { after: ["C-001", "C-002"] }),
];

test("valid plan without --waves", (t) => {
  const r = run(["--root", plan(t, valid())]);
  assert.equal(r.status, 0);
  assert.equal(r.out, "OK: 3 cells, 0 warning(s)\n");
});

test("valid plan with --waves", (t) => {
  const r = run(["--root", plan(t, valid()), "--waves"]);
  assert.equal(r.status, 0);
  assert.equal(r.out, "OK: 3 cells, 0 warning(s)\nwave 0: C-001 C-002\nwave 1: C-003\n");
});

test("root defaults to the current directory", (t) => {
  const r = run([], plan(t, valid()));
  assert.equal(r.status, 0);
  assert.equal(r.out, "OK: 3 cells, 0 warning(s)\n");
});

test("warnings are printed and do not fail", (t) => {
  const input = { from: "C-001", kind: "contract", contract: "x()" };
  const root = plan(t, [cell("C-001", "app/a.ts", { provides: ["x()"] }), cell("C-002", "app/b.ts", { inputs: [input] })]);
  const r = run(["--root", root]);
  assert.equal(r.status, 0);
  assert.equal(
    r.out,
    "WARN  C-002 uses a contract of C-001 but no integration cell depends on both (real wiring would go untested)\n" +
      "OK: 2 cells, 1 warning(s)\n",
  );
});

test("cycle", (t) => {
  const root = plan(t, [
    cell("C-001", "app/a.ts", { after: ["C-002"] }),
    cell("C-002", "app/b.ts", { after: ["C-001"] }),
  ]);
  for (const args of [["--root", root], ["--root", root, "--waves"]]) {
    const r = run(args);
    assert.equal(r.status, 1);
    assert.match(r.out, /^ERROR dependency cycle: C-00\d -> C-00\d/m);
    assert.match(r.out, /^INVALID: 1 error\(s\)$/m);
    assert.doesNotMatch(r.out, /^wave /m);
  }
});

test("unknown reference", (t) => {
  const r = run(["--root", plan(t, [cell("C-001", "app/a.ts", { after: ["C-999"] })])]);
  assert.equal(r.status, 1);
  assert.equal(r.out, "ERROR C-001: after: unknown cell 'C-999'\nINVALID: 1 error(s)\n");
});

test("overlapping parallel paths", (t) => {
  const r = run(["--root", plan(t, [cell("C-001", "app/a.ts"), cell("C-002", "app/a.ts")]), "--waves"]);
  assert.equal(r.status, 1);
  assert.equal(
    r.out,
    "ERROR C-001 and C-002 can run in parallel but their paths overlap: app/a.ts ~ app/a.ts " +
      "(add an 'after' edge or split the paths)\nINVALID: 1 error(s)\n",
  );
});

test("this repository's own cells are valid", () => {
  const r = run(["--root", REPO, "--waves"]);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /^OK: \d+ cells, \d+ warning\(s\)$/m);
  assert.match(r.out, /^wave 0: C-\d+/m);
});
