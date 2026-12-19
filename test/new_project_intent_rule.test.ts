// Decision N1: the owner's words block in intents/I-001.md stays unchanged and within 4 KB.
import assert from "node:assert/strict";
import { test } from "node:test";
import { OWNER_WORDS_MAX_BYTES, ownerWordsProblems, validateGenesisOutput } from "../src/genesis.ts";

const P = "intents/I-001.md";
const HEAD = "## Owner's words";
const front = "---\nid: I-001\nkind: intent\ntitle: Idea\n---\n\n";
const withWords = (words: string, rest = "") => `${front}${HEAD}\n${words}\n${rest}`;

test("unchanged block passes", () => {
  const main = withWords("A small shop app.");
  assert.deepEqual(ownerWordsProblems(P, main, main), []);
});

test("an interview appended after the block passes", () => {
  const main = withWords("A small shop app.");
  const work = main + "\n## Interview\nQ: who? A: me\n";
  assert.deepEqual(ownerWordsProblems(P, work, main), []);
});

test("an edited word fails", () => {
  const problems = ownerWordsProblems(P, withWords("A big shop app."), withWords("A small shop app."));
  assert.equal(problems.length, 1);
  assert.match(problems[0], /owner's words stay unchanged/);
});

test("a deleted block fails", () => {
  const problems = ownerWordsProblems(P, `${front}## Interview\nQ\n`, withWords("A small shop app."));
  assert.equal(problems.length, 1);
  assert.match(problems[0], /deleted/);
});

test("a block of 4096 bytes passes and of 4097 fails", () => {
  const room = OWNER_WORDS_MAX_BYTES - new TextEncoder().encode(`${HEAD}\n\n`).length;
  const ok = withWords("a".repeat(room));
  assert.deepEqual(ownerWordsProblems(P, ok, null), []);
  const big = withWords("a".repeat(room + 1));
  const problems = ownerWordsProblems(P, big, null);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /at most 4096 bytes/);
});

test("multibyte text is counted in bytes", () => {
  const room = OWNER_WORDS_MAX_BYTES - new TextEncoder().encode(`${HEAD}\n\n`).length;
  // 2-byte characters: half the room in characters is exactly the room in bytes.
  const ok = withWords("é".repeat(room / 2));
  assert.deepEqual(ownerWordsProblems(P, ok, null), []);
  // Fewer characters than 4096, but more bytes.
  const over = withWords("é".repeat(room / 2 + 1));
  assert.equal(over.length < OWNER_WORDS_MAX_BYTES + 100, true);
  assert.equal(ownerWordsProblems(P, over, null).length, 1);
});

test("without a file on main the identity rule does not apply", () => {
  assert.deepEqual(ownerWordsProblems(P, withWords("anything"), null), []);
  assert.deepEqual(ownerWordsProblems(P, withWords("anything"), undefined), []);
});

test("validateGenesisOutput reports the rule for I-001 and ignores other items", () => {
  const main = withWords("A small shop app.");
  const run = (itemId: string, content: string, baseIntent: string | null) =>
    validateGenesisOutput({ itemId, context: [], budgetKb: 1, files: [{ path: `intents/${itemId}.md`, content }], baseIntent });
  const bad = run("I-001", withWords("Changed."), main);
  assert.equal(bad.ok, false);
  assert.equal(!bad.ok && bad.errors.some((e) => e.includes("owner's words stay unchanged")), true);
  const other = run("I-002", withWords("Changed."), main);
  assert.equal(!other.ok && other.errors.some((e) => e.includes("owner's words")), false);
});
