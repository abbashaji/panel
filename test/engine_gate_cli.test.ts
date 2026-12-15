import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { posixOnly } from "./support/platform.ts";

const GATE = join(dirname(fileURLToPath(import.meta.url)), "..", "engine", "gate.ts");
const temps: string[] = [];

after(() => {
  for (const d of temps) rmSync(d, { recursive: true, force: true });
});

function gate(args: string[]) {
  return spawnSync(process.execPath, [GATE, ...args], { encoding: "utf8" });
}

function git(cwd: string, ...args: string[]): void {
  const r = spawnSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args], {
    encoding: "utf8",
  });
  assert.equal(r.status, 0, r.stderr);
}

/** A trusted checkout with one cell, and a work repository on cell/C-001 that adds out.txt. */
function fixture(cmds: string[]) {
  const root = mkdtempSync(join(tmpdir(), "gate-cli-"));
  temps.push(root);
  const trusted = join(root, "trusted");
  const work = join(root, "work");
  mkdirSync(join(trusted, "cells"), { recursive: true });
  mkdirSync(work);
  const yaml = [
    "id: C-001",
    "title: Demo cell",
    "goal: Write the output file.",
    "after: []",
    "read: []",
    "allowed_paths:",
    "  - out.txt",
    "outputs:",
    "  - out.txt",
    "acceptance:",
    ...cmds.map((c) => `  - cmd: ${JSON.stringify(c)}`),
  ];
  writeFileSync(join(trusted, "cells", "C-001.yaml"), yaml.join("\n") + "\n");
  git(work, "init", "-q", "-b", "main");
  git(work, "commit", "-q", "--allow-empty", "-m", "init");
  git(work, "checkout", "-q", "-b", "cell/C-001");
  writeFileSync(join(work, "out.txt"), "hi\n");
  git(work, "add", "out.txt");
  git(work, "commit", "-q", "-m", "work");
  const flags = [
    "--trusted", trusted, "--work", work, "--branch", "cell/C-001", "--title", "cell(C-001): demo",
    "--base-ref", "main",
  ];
  return { root, work, flags };
}

const CMDS = ["test -f out.txt", "echo boom; exit 3", "echo never"];

test("missing required flags and bad choices exit 2", () => {
  const none = gate([]);
  assert.equal(none.status, 2);
  assert.match(none.stderr, /--trusted is required for mode all/);
  const check = gate(["--mode", "check", "--trusted", "x", "--work", "y", "--branch", "z"]);
  assert.equal(check.status, 2);
  assert.match(check.stderr, /--title is required for mode check/);
  assert.equal(gate(["--mode", "nope"]).status, 2);
  assert.equal(gate(["--index", "x"]).status, 2);
});

test("mode all: static pass, then stop at the first failing command", posixOnly, () => {
  const f = fixture(CMDS);
  const dry = gate(f.flags);
  assert.equal(dry.stdout, "PASS C-001 (acceptance not run)\n");
  assert.equal(dry.status, 0);

  const summary = join(f.root, "out", "summary.txt");
  const run = gate([...f.flags, "--run-acceptance", "--summary", summary]);
  const expected =
    "FAIL C-001\n- acceptance failed (exit 3): echo boom; exit 3\nboom\n" +
    "- acceptance command #2 produced no result (job crashed or was cancelled)";
  // With a static pass, commands that never ran are listed too, exactly like the Python gate.
  assert.equal(run.stdout, expected + "\n");
  assert.equal(run.status, 1);
  assert.equal(readFileSync(summary, "utf8").replace(/\r\n/g, "\n"), expected + "\n");
});

test("mode check writes check.json and the job matrix", () => {
  const f = fixture(CMDS);
  const checkFile = join(f.root, "out", "check.json");
  const output = join(f.root, "github_output");
  const r = gate(["--mode", "check", ...f.flags, "--check-file", checkFile, "--github-output", output]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "check C-001: 0 problem(s), 3 acceptance command(s)\n");
  const data = JSON.parse(readFileSync(checkFile, "utf8"));
  assert.deepEqual([data.label, data.problems, data.cmds], ["C-001", [], CMDS]);
  assert.equal(typeof data.timeout, "number");
  assert.equal(readFileSync(output, "utf8").replace(/\r\n/g, "\n"), 'matrix={"index": [0, 1, 2]}\nrunnable=true\n');
});

test("mode check on a bad branch reports the problem and an empty matrix", () => {
  const f = fixture(CMDS);
  const output = join(f.root, "github_output");
  const r = gate(["--mode", "check", ...f.flags, "--branch", "main", "--github-output", output]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "check main: 1 problem(s), 0 acceptance command(s)\n- branch 'main' must be cell/C-NNN\n");
  assert.equal(readFileSync(output, "utf8").replace(/\r\n/g, "\n"), 'matrix={"index": []}\nrunnable=false\n');
});

test("modes run-one and aggregate", posixOnly, () => {
  const f = fixture(CMDS.slice(0, 2));
  const checkFile = join(f.root, "check.json");
  const results = join(f.root, "results");
  assert.equal(gate(["--mode", "check", ...f.flags, "--check-file", checkFile]).status, 0);
  const runOne = (i: number) =>
    gate([
      "--mode", "run-one", "--check-file", checkFile, "--work", f.work, "--index", String(i),
      "--result", join(results, `r${i}`, "result.json"),
    ]);
  const aggregate = () => gate(["--mode", "aggregate", "--check-file", checkFile, "--results-dir", results]);

  const out = runOne(5);
  assert.equal(out.status, 1);
  assert.equal(out.stdout, "no acceptance command #5\n");
  assert.equal(existsSync(results), false);

  const first = runOne(0);
  assert.equal(first.status, 0, first.stderr);
  assert.equal(first.stdout, "#0 exit 0: test -f out.txt\n");
  const missing = aggregate();
  assert.equal(missing.status, 1);
  assert.equal(
    missing.stdout,
    "FAIL C-001\n- acceptance command #1 produced no result (job crashed or was cancelled)\n",
  );

  const second = runOne(1);
  assert.equal(second.status, 1);
  assert.equal(second.stdout, "#1 exit 3: echo boom; exit 3\n");
  const res = JSON.parse(readFileSync(join(results, "r1", "result.json"), "utf8"));
  assert.deepEqual(res, { index: 1, cmd: "echo boom; exit 3", rc: 3, tail: "boom" });
  writeFileSync(join(results, "broken.json"), "{");
  const failed = aggregate();
  assert.equal(failed.status, 1);
  assert.equal(failed.stdout, "FAIL C-001\n- acceptance failed (exit 3): echo boom; exit 3\nboom\n");

  writeFileSync(join(results, "r1", "result.json"), JSON.stringify({ index: 1, cmd: "x", rc: 0, tail: "" }));
  const passed = aggregate();
  assert.equal(passed.status, 0);
  assert.equal(passed.stdout, "PASS C-001 (acceptance 2/2)\n");
});
