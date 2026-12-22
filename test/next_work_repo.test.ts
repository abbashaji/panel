// next_work_repo.test.ts (C-352): next_work with repo reads and works on that repository only.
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

const ALICE = { name: "alice", repos: ["o/a", "o/b"] };
const BOB = { name: "bob", repos: ["o/a", "o/b"] };

function seed(project: string, priority: number): FakeGitHub {
  const fx = new FakeGitHub();
  fx.commit("main", { "blueprint.yaml": lines(`project: ${project}`, "lease_minutes: 60"), "cells/C-001.yaml": CELL("C-001", priority) }, "plan");
  return fx;
}

/** Two repos behind a wildcard allow-list; `asked` records every repository the api is asked about. */
function setup() {
  const repos: Record<string, FakeGitHub> = { "o/a": seed("a", 9), "o/b": seed("b", 1) };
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
  const env = { GITHUB_TOKEN: "t", DEFAULT_REPO: "o/a", ALLOWED_REPOS: "o/*", OAUTH_KV: kv } as unknown as Env;
  const clock = repos["o/a"];
  let n = 0;
  const opts: engine.EngineOptions = { mainBranch: "main", historyPages: 5, now: () => clock.clock, sleep: async (ms) => clock.tick(ms), uuid: () => `u${++n}` };
  const as = (props: unknown) => toolHandlers(env, opts, () => api, props);
  return { repos, asked, as };
}

const first = (reply: string) => reply.split(NL)[0];
const onlyAsked = (asked: string[]) => [...new Set(asked)];
const cellBranches = (fx: FakeGitHub) => [...fx.refs.keys()].filter((b) => b.startsWith("cell/"));

for (const [label, props] of [["a teammate", ALICE], ["the owner", {}]] as const) {
  test(`with repo, ${label} claims there and no other repository is asked about`, async () => {
    const { repos, asked, as } = setup();
    const reply = await as(props).next_work({ repo: " o/b " });
    assert.ok(first(reply).startsWith("CLAIMED C-001 base="), first(reply));
    assert.ok(first(reply).includes(" repo=o/b "), first(reply));
    assert.deepEqual(onlyAsked(asked), ["o/b"]);
    assert.deepEqual(cellBranches(repos["o/a"]), []);
  });
}

test("a repository outside the grant or the allow-list is refused and nothing is read", async () => {
  const { asked, as } = setup();
  const carol = { name: "carol", repos: ["o/a"] };
  assert.equal(await as(carol).next_work({ repo: "o/b" }), "NOT_IN_SCOPE: o/b is not a repository your connection may work on.");
  assert.equal(await as({}).next_work({ repo: "evil/x" }), "NOT_IN_SCOPE: evil/x is not a repository your connection may work on.");
  assert.deepEqual(asked, []);
});

test("nothing ready in the named repository answers NONE_READY for it alone", async () => {
  const { asked, as } = setup();
  await as(BOB).next_work({ repo: "o/b" });
  asked.length = 0;
  const reply = await as(ALICE).next_work({ repo: "o/b" });
  assert.ok(reply.startsWith("NONE_READY"), reply);
  assert.ok(reply.includes("pass repo=o/b again"), reply);
  assert.ok(!reply.includes("o/a"), reply);
  assert.deepEqual(onlyAsked(asked), ["o/b"]);
});
