import { test } from "node:test";
import assert from "node:assert/strict";
import { validateGenesisOutput } from "../src/genesis.ts";

const INTENT = "---\nid: I-001\nkind: intent\ntitle: Founder companion system\n---\nProblem, outcome, users, constraints.\n";
const CONTEXT = ["docs/charter.md", "docs/architecture.md"];

function base() {
  return {
    itemId: "I-001",
    context: CONTEXT,
    budgetKb: 8,
    files: [
      { path: "intents/I-001.md", content: INTENT },
      { path: "docs/charter.md", content: "# Charter\nWhy." },
      { path: "docs/architecture.md", content: "# Architecture\nHow." },
    ],
  };
}

function errorsOf(r: ReturnType<typeof validateGenesisOutput>): string[] {
  assert.equal(r.ok, false);
  return r.ok ? [] : r.errors;
}

test("valid output passes", () => {
  assert.deepEqual(validateGenesisOutput(base()), { ok: true });
});

test("empty context list requires only the intent", () => {
  const r = validateGenesisOutput({
    itemId: "I-001",
    context: [],
    budgetKb: 8,
    files: [{ path: "intents/I-001.md", content: INTENT }],
  });
  assert.deepEqual(r, { ok: true });
});

test("missing intent is an error", () => {
  const input = base();
  input.files = input.files.filter((f) => f.path !== "intents/I-001.md");
  const errors = errorsOf(validateGenesisOutput(input));
  assert.ok(errors.some((e) => e.includes("intents/I-001.md") && e.includes("missing")));
});

test("invalid intent is an error", () => {
  const input = base();
  input.files[0] = { path: "intents/I-001.md", content: "---\nid: I-002\nkind: intent\ntitle: X\n---\nbody\n" };
  const errors = errorsOf(validateGenesisOutput(input));
  assert.ok(errors.some((e) => e.includes("intents/I-001.md")));
});

test("missing context file is an error", () => {
  const input = base();
  input.files = input.files.filter((f) => f.path !== "docs/architecture.md");
  const errors = errorsOf(validateGenesisOutput(input));
  assert.ok(errors.some((e) => e.includes("docs/architecture.md") && e.includes("missing")));
});

test("empty context file is an error", () => {
  const input = base();
  input.files[1] = { path: "docs/charter.md", content: " \n\n" };
  const errors = errorsOf(validateGenesisOutput(input));
  assert.ok(errors.some((e) => e.includes("docs/charter.md") && e.includes("empty")));
});

test("context over the size budget is an error", () => {
  const input = base();
  input.budgetKb = 1;
  input.files[1] = { path: "docs/charter.md", content: "x".repeat(1025) };
  const errors = errorsOf(validateGenesisOutput(input));
  assert.ok(errors.some((e) => e.includes("budget")));
});

test("context exactly at the budget passes", () => {
  const input = base();
  input.budgetKb = 1;
  input.context = ["docs/charter.md"];
  input.files = [
    { path: "intents/I-001.md", content: INTENT },
    { path: "docs/charter.md", content: "x".repeat(1024) },
  ];
  assert.deepEqual(validateGenesisOutput(input), { ok: true });
});

test("any other changed path is an error", () => {
  const input = base();
  input.files.push({ path: "src/other.ts", content: "export {};" });
  const errors = errorsOf(validateGenesisOutput(input));
  assert.ok(errors.some((e) => e.includes("src/other.ts")));
});

test("another intent file is an error", () => {
  const input = base();
  input.files.push({ path: "intents/I-002.md", content: INTENT });
  const errors = errorsOf(validateGenesisOutput(input));
  assert.ok(errors.some((e) => e.includes("intents/I-002.md")));
});

test("all errors are returned at once", () => {
  const errors = errorsOf(
    validateGenesisOutput({
      itemId: "I-001",
      context: CONTEXT,
      budgetKb: 8,
      files: [{ path: "extra.txt", content: "x" }],
    }),
  );
  assert.ok(errors.length >= 4);
  assert.ok(errors.some((e) => e.includes("intents/I-001.md")));
  assert.ok(errors.some((e) => e.includes("docs/charter.md")));
  assert.ok(errors.some((e) => e.includes("docs/architecture.md")));
  assert.ok(errors.some((e) => e.includes("extra.txt")));
});
