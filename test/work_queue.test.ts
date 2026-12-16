import { test } from "node:test";
import assert from "node:assert/strict";
import { computeState, type Cell, type State } from "../src/plan.ts";
import { nextWork, type RepoState } from "../src/work_queue.ts";

const ann = { name: "ann", repos: ["o/a", "o/b"] };
const cell = (id: string, priority = 0): Cell => ({ id, priority });

function repo(name: string, list: Cell[], extra: Partial<RepoState> = {}, claims: Record<string, number> = {}): RepoState {
  const cells = Object.fromEntries(list.map((c) => [c.id, c]));
  return { repo: name, cells, state: computeState(cells, [], claims), ...extra };
}

test("no repos or nothing ready gives none", () => {
  assert.equal(nextWork([], ann), null);
  assert.equal(nextWork([repo("o/a", [])], ann), null);
});

test("priority decides across repos, whatever the input order", () => {
  const a = repo("o/a", [cell("C-001", 1)]);
  const b = repo("o/b", [cell("C-002", 5)]);
  const want = { kind: "build", repo: "o/b", id: "C-002", priority: 5, resume: false };
  assert.deepEqual(nextWork([a, b], ann), want);
  assert.deepEqual(nextWork([b, a], ann), want);
});

test("equal priority breaks the tie by repo name", () => {
  const a = repo("o/a", [cell("C-009")]);
  const b = repo("o/b", [cell("C-001")]);
  assert.equal(nextWork([b, a], ann)?.repo, "o/a");
});

test("never leaves the grant scope; only the owner has the wildcard", () => {
  const out = repo("o/c", [cell("C-001", 9)], { claims: { "C-001": "ann" } }, { "C-001": 1 });
  assert.equal(nextWork([out], ann), null);
  assert.equal(nextWork([out], { name: "ann", repos: ["*"] }), null);
  assert.equal(nextWork([repo("o/c", [cell("C-001")])], { name: "owner", repos: ["*"] })?.id, "C-001");
});

test("items reserved for others are skipped", () => {
  const a = repo("o/a", [cell("C-001", 9), cell("C-002", 1)], { reserved: { "C-001": "bob" } });
  assert.equal(nextWork([a], ann)?.id, "C-002");
  assert.equal(nextWork([{ ...a, reserved: { "C-001": "ann" } }], ann)?.id, "C-001");
});

test("a repeat call resumes her claim, live or expired, over higher priority work", () => {
  const b = repo("o/b", [cell("C-002", 9)]);
  for (const age of [1, 500]) {
    const a = repo("o/a", [cell("C-001")], { claims: { "C-001": "ann" } }, { "C-001": age });
    assert.deepEqual(nextWork([b, a], ann), { kind: "build", repo: "o/a", id: "C-001", priority: 0, resume: true });
  }
});

test("a live claim of someone else is not handed out", () => {
  const a = repo("o/a", [cell("C-001")], { claims: { "C-001": "bob" } }, { "C-001": 1 });
  assert.equal(nextWork([a], ann), null);
});

test("a claim waiting on a human does not block new work", () => {
  const cells = { "C-001": cell("C-001"), "C-002": cell("C-002") };
  const state = computeState(cells, [], { "C-001": 500 }, 60, {}, 45, 4, { feedback: ["C-001"] });
  const got = nextWork([{ repo: "o/a", cells, state, claims: { "C-001": "ann" } }], ann);
  assert.equal(got?.id, "C-002");
  assert.equal(got?.resume, false);
});

test("an urgent reclaim beats higher priority new work in another repo", () => {
  const state: State = { status: "ready", ready: [{ id: "C-001", reclaim: true, critical: true, released: false }], locked: [], waiting: [] };
  const a: RepoState = { repo: "o/a", cells: { "C-001": cell("C-001") }, state };
  assert.equal(nextWork([repo("o/b", [cell("C-002", 9)]), a], ann)?.id, "C-001");
});
