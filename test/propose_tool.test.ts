// The propose_plan connector tool: grant scope, no Steward session, only proposals/ is written.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import * as engine from "../src/engine.ts";
import { toolHandlers, type Env } from "../src/tools.ts";
import { FakeGitHub } from "./fakegh.ts";

const here = dirname(fileURLToPath(import.meta.url));

beforeEach(() => engine.clearPlanCache());

function seed(): FakeGitHub {
  const fx = new FakeGitHub();
  const files: Record<string, string> = { "blueprint.yaml": readFileSync(join(here, "example/blueprint.yaml"), "utf-8") };
  for (const f of readdirSync(join(here, "example/cells"))) files[`cells/${f}`] = readFileSync(join(here, "example/cells", f), "utf-8");
  fx.commit("main", files, "plan");
  return fx;
}

function handlers(fx: FakeGitHub, props: unknown = {}, over: Partial<Env> = {}) {
  let n = 0;
  const opts: engine.EngineOptions = { mainBranch: "main", historyPages: 5, now: () => fx.clock, sleep: async (ms) => fx.tick(ms), uuid: () => `u${++n}` };
  const env = { GITHUB_TOKEN: "t", DEFAULT_REPO: "o/r", ...over } as Env;
  return toolHandlers(env, opts, () => fx, props);
}

const CELL = `id: C-900\ntitle: t\ngoal: g\nprovides:\n  - "src/C-900.py: def f()"\nallowed_paths: [src/C-900.py]\noutputs: [src/C-900.py]\nacceptance:\n  - cmd: "true"\n`;
const ARGS = { repo: "o/r", title: "A plan", cells: [{ id: "C-900", yaml: CELL }] };
const mainPaths = (fx: FakeGitHub) => Object.keys(fx.trees.get(fx.commits.get(fx.refs.get("main")!)!.tree)!);

test("an in-scope grant proposes without a steward_session and writes no cell", async () => {
  for (const props of [{}, { name: "sam", repos: ["o/r"] }]) {
    engine.clearPlanCache();
    const fx = seed();
    const out = await handlers(fx, props).propose_plan(ARGS);
    assert.match(out, /^OK proposed chat-c-900: C-900\./);
    assert.ok(mainPaths(fx).includes("proposals/chat-c-900/C-900.yaml"));
    assert.ok(!mainPaths(fx).includes("cells/C-900.yaml"));
  }
});

test("a repo outside the grant or the allow-list is NOT_IN_SCOPE with no GitHub call", async () => {
  const fx = seed();
  fx.calls.length = 0;
  const teammate = handlers(fx, { name: "sam", repos: ["o/other"] });
  assert.match(await teammate.propose_plan(ARGS), /^NOT_IN_SCOPE/);
  assert.match(await handlers(fx).propose_plan({ ...ARGS, repo: "evil/x" }), /^NOT_IN_SCOPE/);
  assert.deepEqual(fx.calls, []);
});

test("a malformed grant is NOT_AUTHORIZED with no GitHub call", async () => {
  const fx = seed();
  fx.calls.length = 0;
  assert.match(await handlers(fx, { name: 1 }).propose_plan(ARGS), /^NOT_AUTHORIZED/);
  assert.deepEqual(fx.calls, []);
});
