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

const ok = (index: number): object => ({ index, cmd: `cmd ${index}`, rc: 0, tail: "" });
const bad = (index: number, lines: number): object => ({
  index, cmd: `cmd ${index}`, rc: index + 1, tail: Array.from({ length: lines }, (_, i) => `c${index} line ${i}`).join("\n"),
});

/** files: path below the results directory -> object (written as JSON) or raw text; null: no --results-dir. */
function aggregate(nCmds: number, files: Record<string, object | string> | null, problems: string[] = []): Run {
  const dirs = bare();
  const cmds = Array.from({ length: nCmds }, (_, i) => `cmd ${i}`);
  seedCheck(dirs, "agg", { label: "C-001", problems, cmds, timeout: 30 });
  const results = join(dirs.tmp, "results");
  for (const [path, content] of Object.entries(files ?? {})) {
    write(join(results, path), typeof content === "string" ? content : JSON.stringify(content));
  }
  const args = (impl: string): string[] => [
    "--mode", "aggregate", "--summary", join(dirs.tmp, `sum-${impl}.txt`), ...(files ? ["--results-dir", results] : []),
  ];
  const py = runPython(args("py"), dirs, "agg");
  const ts = runTs(args("ts"), dirs, "agg");
  compare(py, ts);
  const summary = readText(join(dirs.tmp, "sum-py.txt"));
  assert.notEqual(summary, null);
  assert.equal(readText(join(dirs.tmp, "sum-ts.txt")), summary, "--summary file");
  return py;
}

test("aggregate: all passing", () => {
  assert.equal(aggregate(2, { "r0.json": ok(0), "r1.json": ok(1) }).code, 0);
});

test("aggregate: one failure", () => {
  const py = aggregate(2, { "r0.json": ok(0), "r1.json": bad(1, 30) });
  assert.equal(py.code, 1);
  assert.match(py.stdout, /c1 line 10\n/);
});

test("aggregate: three failures, tail sizing and line cap", () => {
  const py = aggregate(3, { "b/r2.json": bad(2, 40), "a/r1.json": bad(1, 40), "a.json": bad(0, 40) });
  assert.equal(py.code, 1);
  assert.ok(py.stdout.trimEnd().split("\n").length <= 35);
});

test("aggregate: missing result file", () => {
  const py = aggregate(3, { "r0.json": ok(0), "r2.json": ok(2) });
  assert.match(py.stdout, /acceptance command #1 produced no result/);
});

test("aggregate: non-JSON and unrelated files are skipped", () => {
  const py = aggregate(1, { "r0.json": ok(0), "broken.json": "not json {", "list.json": [1], "other.json": { a: 1 } });
  assert.equal(py.code, 0);
});

test("aggregate: no results at all", () => {
  assert.equal(aggregate(2, {}).code, 1);
  assert.equal(aggregate(2, null).code, 1);
});

test("aggregate: problems from the check file", () => {
  const problems = Array.from({ length: 12 }, (_, i) => `problem ${i}`);
  const py = aggregate(2, {}, problems);
  assert.equal(py.code, 1);
  assert.doesNotMatch(py.stdout, /produced no result|problem 10/);
});

function all(cmds: string[], timeout = 30): [Run, Dirs] {
  const cell = {
    id: "C-001", title: "t", goal: "g", after: [], read: [], allowed_paths: ["src/**"], outputs: ["src/a.txt"],
    acceptance: cmds.map((cmd) => ({ cmd })),
  };
  const dirs = buildScenario({
    cells: { "C-001": cell },
    blueprint: JSON.stringify({ acceptance_timeout_s: timeout }),
    changes: { "src/a.txt": "a\n" },
  });
  const args = (impl: string): string[] => [
    "--mode", "all", "--trusted", dirs.trusted, "--work", dirs.work, "--branch", "cell/C-001", "--title",
    "cell(C-001): t", "--run-acceptance", "--summary", join(dirs.tmp, `sum-${impl}.txt`),
  ];
  const py = runPython(args("py"), dirs, "all");
  const ts = runTs(args("ts"), dirs, "all");
  compare(py, ts);
  const summary = readText(join(dirs.tmp, "sum-py.txt"));
  assert.notEqual(summary, null);
  assert.equal(readText(join(dirs.tmp, "sum-ts.txt")), summary, "--summary file");
  return [py, dirs];
}

test("all: every command passes", () => {
  const [py] = all(["echo one", "echo two"]);
  assert.equal(py.stdout, "PASS C-001 (acceptance 2/2)\n");
});

test("all: stops at the first failing command", () => {
  const [py, dirs] = all(["echo one", "echo boom; exit 3", "echo never > marker"]);
  assert.match(py.stdout, /acceptance failed \(exit 3\)/);
  assert.equal(existsSync(join(dirs.work, "marker")), false);
});

test("all: timeout", () => {
  const [py] = all(["sleep 3"], 1);
  assert.match(py.stdout, /timed out after 1s/);
});
