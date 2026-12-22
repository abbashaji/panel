// next_work_repo.test.ts (C-349): next_work with repo reads and works on that repository only.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

import * as engine from "../src/engine.ts";
import { toolHandlers, type Env } from "../src/tools.ts";
import { FakeGitHub } from "./fakegh.ts";

beforeEach(() => engine.clearPlanCache());

const NL = String.fromCharCode(10);
const lines = (...l: string[]) => l.join(NL) + NL;
const CELL = (id: string, priority: number) =>
  lines(`id: ${id}`, "title: t", "goal: g", `priority: ${priority}`, "provides:", `  - "src/${id}.py: def f()"`, `allowed_paths: [src/${id}.py]`, `outputs: [src/${id}.py]`, "acceptance:", `  - cmd: "true"`);

function seed(cells: Record<string, number>): FakeGitHub {
  const fx = new FakeGitHub();
  const files: Record<string, string> = { "blueprint.yaml": lines("project: p", "lease_minutes: 60") };
  for (const [id, priority] of Object.entries(cells)) files[`cells/${id}.yaml`] = CELL(id, priority);
  fx.commit("main", files, "plan");
  return fx;
}

/** A fake api over several repos that records every repository it is asked about, and every listing. */
function setup(repos: Record<string, FakeGitHub>, grantRepos: string[], allowed: string) {
  const asked: string[] = [];
  const api: any = new Proxy(
    {},
    {
      get: (_t, prop: string) => {
        if (prop === "then") return undefined;
        if (prop === "listRepos")
          return async () => {
            asked.push("listRepos");
            return Object.keys(repos);
          };
        return (repo: string, ...args: unknown[]) => {
          asked.push(repo);
          return (repos[repo] as any)[prop](repo, ...args);
        };
      },
    },
  );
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
  const env = { GITHUB_TOKEN: "t", DEFAULT_REPO: "o/a", ALLOWED_REPOS: allowed, OAUTH_KV: kv } as unknown as Env;
  const clock = Object.values(repos)[0];
  let n = 0;
  const opts: engine.EngineOptions = { mainBranch: "main", historyPages: 5, now: () => clock.clock, sleep: async (ms) => clock.tick(ms), uuid: () => `u${++n}` };
  const as = (name: string) => toolHandlers(env, opts, () => api, { name, repos: grantRepos });
  return { asked, as };
}

const first = (reply: string) => reply.split(NL)[0];
const cellBranches = (fx: FakeGitHub) => [...fx.refs.keys()].filter((b) => b.startsWith("cell/"));

test("with repo only that repository is asked about, even under a wildcard with better work elsewhere", async () => {
  const a = seed({ "C-001": 9 });
  const b = seed({ "C-001": 1 });
  const { as, asked } = setup({ "o/a": a, "o/b": b }, ["*"], "o/*");
  const reply = await as("alice").next_work({ repo: "o/b" });
  assert.ok(first(reply).startsWith("CLAIMED C-001 base="), first(reply));
  assert.ok(first(reply).includes(" repo=o/b "), first(reply));
  assert.deepEqual([...new Set(asked)], ["o/b"]);
  assert.deepEqual(cellBranches(a), []);
});

test("a repository outside the grant or the allow-list is refused and nothing is read", async () => {
  const { as, asked } = setup({ "o/a": seed({ "C-001": 1 }), "o/b": seed({ "C-001": 1 }) }, ["o/a"], "o/a,o/b");
  for (const repo of ["o/b", "x/y"]) {
    assert.equal(await as("alice").next_work({ repo }), `NOT_IN_SCOPE: ${repo} is not a repository your connection may work on.`);
  }
  assert.deepEqual(asked, []);
});

test("nothing ready in the named repository answers NONE_READY for it alone", async () => {
  const a = seed({ "C-001": 9 });
  const b = seed({ "C-001": 1 });
  const { as, asked } = setup({ "o/a": a, "o/b": b }, ["*"], "o/*");
  assert.ok(first(await as("bob").next_work({ repo: "o/b" })).startsWith("CLAIMED C-001 "));
  asked.length = 0;
  const reply = await as("alice").next_work({ repo: "o/b" });
  assert.ok(reply.startsWith("NONE_READY"), reply);
  assert.ok(reply.includes("o/b"), reply);
  assert.ok(!reply.includes("o/a"), reply);
  assert.deepEqual([...new Set(asked)], ["o/b"]);
  assert.deepEqual(cellBranches(a), []);
});
