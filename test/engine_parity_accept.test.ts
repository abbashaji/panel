// Parity of the acceptance side of the gate: run-one, aggregate and mode all, Python versus TypeScript.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { buildScenario, compare, runPython, runTs } from "./engine_parity_lib.ts";
import type { Dirs, Run } from "./engine_parity_lib.ts";

function write(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text, "utf8");
}

function bare(): Dirs {
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), "parity-acc-")));
  const work = join(tmp, "work");
  mkdirSync(work);
  return { tmp, trusted: join(tmp, "trusted"), work };
}

/** The harness appends its own --check-file (out-<impl>-<name>/check.json), so the input is written there. */
function seedCheck(dirs: Dirs, name: string, data: object): void {
  for (const impl of ["py", "ts"]) write(join(dirs.tmp, `out-${impl}-${name}`, "check.json"), JSON.stringify(data));
}

const readJson = (path: string): unknown => (existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null);
const readText = (path: string): string | null => (existsSync(path) ? readFileSync(path, "utf8") : null);

function runOne(cmd: string, index = 0, timeout = 30): [Run, Record<string, unknown> | null] {
  const dirs = bare();
  seedCheck(dirs, "one", { label: "C-001", problems: [], cmds: [cmd], timeout });
  const args = (impl: string): string[] => [
    "--mode", "run-one", "--work", dirs.work, "--index", String(index), "--result", join(dirs.tmp, `res-${impl}.json`),
  ];
  const py = runPython(args("py"), dirs, "one");
  const ts = runTs(args("ts"), dirs, "one");
  compare(py, ts);
  const result = readJson(join(dirs.tmp, "res-py.json"));
  assert.deepEqual(readJson(join(dirs.tmp, "res-ts.json")), result, "--result file");
  return [py, result as Record<string, unknown> | null];
}

test("run-one: passing command", () => {
  const [py, result] = runOne("echo fine");
  assert.equal(py.code, 0);
  assert.equal(result?.tail, "");
});

test("run-one: failing command keeps stdout then stderr", () => {
  const [py, result] = runOne("echo err >&2; printf 'a\\r\\nb\\rc\\n\\n'; exit 3");
  assert.equal(py.code, 1);
  assert.equal(result?.rc, 3);
});

test("run-one: more than 40 lines", () => {
  const [, result] = runOne("seq 1 100; exit 1");
  assert.equal(String(result?.tail).split("\n").length, 40);
});

test("run-one: timeout", () => {
  const [, result] = runOne("sleep 3", 0, 1);
  assert.equal(result?.rc, 124);
  assert.equal(result?.tail, "timed out after 1s");
});

test("run-one: index out of range", () => {
  for (const index of [1, -1]) {
    const [py, result] = runOne("echo fine", index);
    assert.equal(py.code, 1);
    assert.equal(result, null);
  }
});
