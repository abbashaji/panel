// cross_repo.test.ts (C-178): next_work with no arguments schedules across every repo of the grant (design brief 4.11).
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

import * as engine from "../src/engine.ts";
import { setReservation } from "../src/claim.ts";
import { toolHandlers, type Env } from "../src/tools.ts";
import { FakeGitHub } from "./fakegh.ts";

beforeEach(() => engine.clearPlanCache());

const NL = String.fromCharCode(10);
const lines = (...l: string[]) => l.join(NL) + NL;
const CELL = (id: string, priority: number) =>
  lines(`id: ${id}`, "title: t", "goal: g", `priority: ${priority}`, "provides:", `  - "src/${id}.py: def f()"`, `allowed_paths: [src/${id}.py]`, `outputs: [src/${id}.py]`, "acceptance:", `  - cmd: "true"`);

const ALICE = { name: "alice", repos: ["o/a", "o/b"] };

function seed(project: string, cells: Record<string, number>): FakeGitHub {
  const fx = new FakeGitHub();
  const files: Record<string, string> = { "blueprint.yaml": lines(`project: ${project}`, "lease_minutes: 60") };
  for (const [id, priority] of Object.entries(cells)) files[`cells/${id}.yaml`] = CELL(id, priority);
  fx.commit("main", files, "plan");
  return fx;
}

/** One GitHubApi over several fake repos: every method takes the repo as its first argument. */
function router(repos: Record<string, FakeGitHub>): any {
  return new Proxy(
    {},
    {
      get: (_t, prop: string) => (prop === "then" ? undefined : (repo: string, ...args: unknown[]) => (repos[repo] as any)[prop](repo, ...args)),
    },
  );
}

function setup(repos: Record<string, FakeGitHub>, props: unknown = ALICE) {
  const m = new Map<string, string>();
  const kv = {
    get: async (k: string) => m.get(k) ?? null,
    put: async (k: string, v: string) => {
      m.set(k, v);
    },
    delete: async (k: string) => {
      m.delete(k);
    },
  };
  const env = { GITHUB_TOKEN: "t", DEFAULT_REPO: "o/a", ALLOWED_REPOS: "o/a,o/b", OAUTH_KV: kv } as unknown as Env;
  const clock = Object.values(repos)[0];
  let n = 0;
  const opts: engine.EngineOptions = { mainBranch: "main", historyPages: 5, now: () => clock.clock, sleep: async (ms) => clock.tick(ms), uuid: () => `u${++n}` };
  const api = router(repos);
  return { kv, h: toolHandlers(env, opts, () => api, props) };
}

const first = (reply: string) => reply.split(NL)[0];
const cellBranches = (fx: FakeGitHub) => [...fx.refs.keys()].filter((b) => b.startsWith("cell/"));

test("the highest priority across the grant's repos wins and exactly one item is claimed", async () => {
  const a = seed("a", { "C-001": 1 });
  const b = seed("b", { "C-001": 5, "C-002": 3 });
  const { h } = setup({ "o/a": a, "o/b": b });
  const reply = await h.next_work({});
  assert.ok(first(reply).startsWith("CLAIMED C-001 base="), first(reply));
  assert.ok(first(reply).includes(" repo=o/b "), first(reply));
  assert.deepEqual(cellBranches(a), []);
  assert.deepEqual(cellBranches(b), ["cell/C-001"]);
});

test("the owner grant schedules across the allowed repos too", async () => {
  const a = seed("a", { "C-001": 1 });
  const b = seed("b", { "C-001": 5 });
  const { h } = setup({ "o/a": a, "o/b": b }, {});
  const reply = await h.next_work({});
  assert.ok(first(reply).includes(" repo=o/b "), first(reply));
});

test("an item reserved for someone else is skipped, in favour of the best one in any repo", async () => {
  const a = seed("a", { "C-001": 3 });
  const b = seed("b", { "C-001": 9, "C-002": 1 });
  const { h, kv } = setup({ "o/a": a, "o/b": b });
  await setReservation(kv, "o/b", "C-001", "bob");
  const reply = await h.next_work({});
  assert.ok(first(reply).startsWith("CLAIMED C-001 base="), first(reply));
  assert.ok(first(reply).includes(" repo=o/a "), first(reply));
  assert.deepEqual(cellBranches(b), []);
});

test("one active claim per person holds across repos, even when better work appears elsewhere", async () => {
  const a = seed("a", { "C-001": 1 });
  const b = seed("b", {});
  const { h } = setup({ "o/a": a, "o/b": b });
  assert.ok(first(await h.next_work({})).includes(" repo=o/a "));
  b.commit("main", { "cells/C-002.yaml": CELL("C-002", 9) }, "more work");
  const again = await h.next_work({});
  assert.ok(first(again).startsWith("RESUME C-001 base="), first(again));
  assert.ok(first(again).includes(" repo=o/a"), first(again));
  assert.deepEqual(cellBranches(b), []);
});
