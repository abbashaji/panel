import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

const reporter = new URL("../scripts/test-reporter.mjs", import.meta.url).href;

// Writes one temporary test file, runs it with the reporter and returns what was printed.
function run(source: string): { out: string; file: string; status: number | null } {
  const dir = mkdtempSync(join(tmpdir(), "reporter-"));
  try {
    const path = join(dir, "sample.test.mjs");
    writeFileSync(path, source);
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    delete env.NODE_OPTIONS;
    const r = spawnSync(process.execPath, ["--test", `--test-reporter=${reporter}`, "--test-reporter-destination=stdout", path], { env, encoding: "utf8" });
    return { out: r.stdout, file: `${basename(dir)}/sample.test.mjs`, status: r.status };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const head = `import { test } from "node:test";\nimport assert from "node:assert/strict";\n`;

test("a failed assert.equal names the file, the test, got and want", () => {
  const r = run(`${head}test("adds up", () => assert.equal(1 + 1, 3));\n`);
  assert.notEqual(r.status, 0);
  const line = r.out.split("\n")[0];
  assert.ok(line.startsWith(`FAILED ${r.file} :: adds up :: `), r.out);
  assert.ok(line.endsWith("(got 2, want 3)"), r.out);
  assert.ok(r.out.endsWith("1 failed, 0 passed\n"), r.out);
});

test("a bad import shows the module-not-found error", () => {
  const r = run(`import "./no-such-module.mjs";\n`);
  assert.notEqual(r.status, 0);
  assert.ok(r.out.startsWith(`FAILED ${r.file} :: `), r.out);
  assert.match(r.out, /Cannot find module .*no-such-module\.mjs/);
  assert.ok(r.out.endsWith("1 failed, 0 passed\n"), r.out);
});

test("an all-passing file prints only the totals", () => {
  const r = run(`${head}test("one", () => assert.ok(true));\ntest("two", () => assert.ok(true));\n`);
  assert.equal(r.status, 0);
  assert.equal(r.out, "0 failed, 2 passed\n");
});
