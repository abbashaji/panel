// wildcard_scope.test.ts (C-347): next_work finds the repositories behind an owner/* allow-list.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

import { blobSha } from "../src/approvals.ts";
import * as engine from "../src/engine.ts";
import { reposInScope } from "../src/next_work.ts";
import { toolHandlers, type Env } from "../src/tools.ts";
import { FakeGitHub } from "./fakegh.ts";

beforeEach(() => engine.clearPlanCache());

const NL = String.fromCharCode(10);
const lines = (...l: string[]) => l.join(NL) + NL;
const CELL = lines("id: C-001", "title: t", "goal: g", "priority: 1", "provides:", '  - "src/a.py: def f()"', "allowed_paths: [src/a.py]", "outputs: [src/a.py]", "acceptance:", '  - cmd: "true"');

function seed(withCell: boolean): FakeGitHub {
  const fx = new FakeGitHub();
  const files: Record<string, string> = { "blueprint.yaml": lines("project: p", "lease_minutes: 60") };
  if (withCell) files["cells/C-001.yaml"] = CELL;
  fx.commit("main", files, "plan");
  return fx;
}

function handlers(repos: Record<string, FakeGitHub>, listRepos: () => Promise<string[]>) {
  const api: any = new Proxy(
    {},
    {
      get: (_t, prop: string) => {
        if (prop === "then") return undefined;
        if (prop === "listRepos") return listRepos;
        return (repo: string, ...args: unknown[]) => (repos[repo] as any)[prop](repo, ...args);
      },
    },
  );
  const m = new Map<string, string>();
  const kv = {
    get: async (k: string) => m.get(k) ?? null,
    put: async (k: string, v: string) => void m.set(k, v),
    delete: async (k: string) => void m.delete(k),
  };
  const env = { GITHUB_TOKEN: "t", ALLOWED_REPOS: "abbashaji/*", OAUTH_KV: kv } as unknown as Env;
  const clock = Object.values(repos)[0] ?? new FakeGitHub();
  let n = 0;
  const opts: engine.EngineOptions = { mainBranch: "main", historyPages: 5, now: () => clock.clock, sleep: async (ms) => clock.tick(ms), uuid: () => `u${++n}` };
  return toolHandlers(env, opts, () => api, {});
}

test("a wildcard-only allow-list claims work in a listed repo", async () => {
  const h = handlers({ "abbashaji/a": seed(true) }, async () => ["abbashaji/a"]);
  const reply = await h.next_work({});
  assert.ok(reply.startsWith("CLAIMED C-001 base="), reply);
  assert.ok(reply.split(NL)[0].includes(" repo=abbashaji/a "), reply);
});

test("a listed repo without cells is scheduled", async () => {
  const h = handlers({ "abbashaji/empty": seed(false) }, async () => ["abbashaji/empty"]);
  const reply = await h.next_work({});
  assert.ok(reply.includes("abbashaji/empty"), reply);
});

test("a listed repo outside the allow-list or the grant is never returned", () => {
  const env = { ALLOWED_REPOS: "abbashaji/*" };
  const resolve = (repo?: string) => engine.resolveRepo(env as unknown as Env, repo);
  const listed = ["other/x", "abbashaji/a", "abbashaji/b"];
  assert.deepEqual(reposInScope(env, { name: "owner", repos: ["*"] } as any, resolve, listed), ["abbashaji/a", "abbashaji/b"]);
  assert.deepEqual(reposInScope(env, { name: "o", repos: ["abbashaji/b"] } as any, resolve, listed), ["abbashaji/b"]);
});

test("a failing listRepos does not throw", async () => {
  const h = handlers({}, async () => {
    throw new Error("boom");
  });
  const reply = await h.next_work({});
  assert.ok(reply.startsWith("NONE_READY: no repository is in scope"), reply);
});

test("a listed repo with a seeded intent gets its genesis item", async () => {
  const fx = new FakeGitHub();
  fx.commit("main", { "blueprint.yaml": lines("project: demo", "lease_minutes: 60", "context:", "  - docs/charter.md", "  - docs/glossary.md", "context_budget_kb: 8") }, "install");
  (fx as any).listTree = async (_repo: string, ref: string) => {
    const head = fx.refs.get(ref)!;
    const treeOid = fx.commits.get(head)!.tree;
    const entries = await Promise.all(Object.entries(fx.trees.get(treeOid)!).map(async ([path, text]) => ({ path, sha: await blobSha(text), type: "blob" as const })));
    return { head, treeOid, entries };
  };
  fx.commit("main", { "cells/.gitkeep": "", "intents/I-001.md": lines("---", "id: I-001", "kind: intent", "title: An idea", "---", "## Owner's words", "An idea") }, "seed the intent");
  const reply = await handlers({ "abbashaji/empty": fx }, async () => ["abbashaji/empty"]).next_work({});
  const first = reply.split(NL)[0];
  assert.ok(first.startsWith("CLAIMED I-001 base="), reply);
  assert.match(first, /repo=abbashaji\/empty(\s|$)/, reply);
  assert.ok(reply.includes("## Owner's words"), reply);
});
