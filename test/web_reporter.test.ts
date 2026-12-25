import { test } from "node:test";
import assert from "node:assert/strict";
import FailuresOnly from "../web/test-reporter.ts";

type Err = { message: string };
type Case = { fullName: string; state: string; errors?: Err[] };

function fakeModule(file: string, opts: { errors?: Err[]; suites?: { fullName: string; errors: Err[] }[]; tests?: Case[] } = {}) {
  return {
    relativeModuleId: file,
    errors: () => opts.errors ?? [],
    children: {
      allSuites: () => (opts.suites ?? []).map((s) => ({ fullName: s.fullName, errors: () => s.errors })),
      allTests: () => (opts.tests ?? []).map((t) => ({ fullName: t.fullName, result: () => ({ state: t.state, errors: t.errors }) })),
    },
  };
}

function run(modules: unknown[], unhandled?: Err[]): string[] {
  const original = console.log;
  const out: string[] = [];
  console.log = (text: string) => void out.push(text);
  try {
    new FailuresOnly().onTestRunEnd(modules, unhandled);
  } finally {
    console.log = original;
  }
  return out.join("\n").split("\n");
}

test("a failed test is named, with the first message line and no colour codes", () => {
  const mod = fakeModule("src/a.test.ts", {
    tests: [
      { fullName: "suite > breaks", state: "failed", errors: [{ message: "\x1b[31mexpected 1\x1b[39m\n    at stack" }] },
      { fullName: "suite > works", state: "passed" },
    ],
  });
  assert.deepEqual(run([mod]), ["FAILED src/a.test.ts :: suite > breaks :: expected 1", "1 failed, 1 passed"]);
});

test("a file that fails to load is named", () => {
  const mod = fakeModule("src/b.test.ts", { errors: [{ message: "Cannot find module './x'" }] });
  assert.deepEqual(run([mod]), ["FAILED src/b.test.ts :: Cannot find module './x'", "1 failed, 0 passed"]);
});

test("a suite error names the suite", () => {
  const mod = fakeModule("src/c.test.ts", { suites: [{ fullName: "outer > inner", errors: [{ message: "hook failed" }] }] });
  assert.deepEqual(run([mod]), ["FAILED src/c.test.ts :: outer > inner :: hook failed", "1 failed, 0 passed"]);
});

test("an unhandled error is reported", () => {
  assert.deepEqual(run([], [{ message: "boom" }]), ["UNHANDLED boom", "1 failed, 0 passed"]);
});

test("an all-passing run prints only the totals", () => {
  const mod = fakeModule("src/d.test.ts", { tests: [{ fullName: "one", state: "passed" }, { fullName: "two", state: "passed" }] });
  assert.deepEqual(run([mod]), ["0 failed, 2 passed"]);
});
