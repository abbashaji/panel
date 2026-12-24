// Handler-level tests for the MCP tool wiring (tools.ts): admin gate, repo policy, tool list.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import * as engine from "../src/engine.ts";
import type { EngineOptions } from "../src/engine.ts";
import { stewardToolHandlers, toolHandlers, type Env } from "../src/tools.ts";
import { mintStewardCode } from "../src/steward_code.ts";
import { FakeGitHub } from "./fakegh.ts";

const here = dirname(fileURLToPath(import.meta.url));
const KEY = "owner-secret";

beforeEach(() => engine.clearPlanCache());

function seed(): FakeGitHub {
  const fx = new FakeGitHub();
  const files: Record<string, string> = { "blueprint.yaml": readFileSync(join(here, "example/blueprint.yaml"), "utf-8") };
  for (const f of readdirSync(join(here, "example/cells"))) files[`cells/${f}`] = readFileSync(join(here, "example/cells", f), "utf-8");
  fx.commit("main", files, "plan");
  return fx;
}

function opts(fx: FakeGitHub): EngineOptions {
  let n = 0;
  return { mainBranch: "main", historyPages: 5, now: () => fx.clock, sleep: async (ms) => fx.tick(ms), uuid: () => `u${++n}` };
}

const envOf = (over: Partial<Env> = {}): Env => ({ GITHUB_TOKEN: "t", DEFAULT_REPO: "o/r", ...over }) as Env;
const handlers = (fx: FakeGitHub, env: Env) => toolHandlers(env, opts(fx), () => fx);

const CELL = (id: string) =>
  `id: ${id}\ntitle: t\ngoal: g\nprovides:\n  - "src/${id}.py: def f()"\nallowed_paths: [src/${id}.py]\noutputs: [src/${id}.py]\nacceptance:\n  - cmd: "true"\n`;

/** Everything a write could change: branch tips, object counts, and write-type calls. */
const WRITE_CALLS = new Set(["commitFiles", "commitEmpty", "createBranch", "fastForward", "putFile", "createPr", "dispatch", "rerunFailed"]);
const state = (fx: FakeGitHub) => JSON.stringify({ refs: [...fx.refs].sort(), commits: fx.commits.size, prs: fx.prs.length, dispatched: fx.dispatched.length });
const writes = (fx: FakeGitHub) => fx.calls.filter((c) => WRITE_CALLS.has(c));

/** A live Steward session through the one-time code; returns it with handlers that share the same code store. */
async function stewardRig(fx: FakeGitHub, over: Partial<Env> = {}) {
  const store = new Map<string, string>();
  const kv = {
    get: async (k: string) => store.get(k) ?? null,
    put: async (k: string, v: string) => {
      store.set(k, v);
    },
    delete: async (k: string) => {
      store.delete(k);
    },
  };
  const env = envOf({ OAUTH_KV: kv as any, ...over });
  const started = await stewardToolHandlers(env, opts(fx), () => fx).steward_next({ code: await mintStewardCode(kv, "o/r") });
  return { h: handlers(fx, env), session: /session=(\S+)/.exec(started)![1] };
}

test("toolHandlers has exactly the 13 tools", () => {
  const keys = Object.keys(handlers(seed(), envOf())).sort();
  assert.deepEqual(keys, ["apply_changes", "cell_signal", "ci_result", "init_blueprint", "next_cell", "next_work", "preflight", "propose_plan", "publish_plan", "read_files", "ready_cells", "submit_cell", "takeover"]);
});

test("no steward_session: takeover and publish_plan write nothing, even with ADMIN_TOKEN unset", async () => {
  const fx = seed();
  await engine.nextCell(fx, "o/r", opts(fx), "claim"); // C-000 running
  const h = handlers(fx, envOf());
  fx.calls.length = 0;
  const before = state(fx);
  for (const key of [undefined, KEY]) {
    assert.match(await h.takeover({ cell_id: "C-000", admin_key: key }), /^NOT_STEWARD/);
    assert.match(await h.publish_plan({ cells: [{ id: "C-900", yaml: CELL("C-900") }], admin_key: key }), /^NOT_STEWARD/);
  }
  assert.equal(state(fx), before);
  assert.deepEqual(writes(fx), []);
});

test("no session or a wrong session -> NOT_STEWARD and no write, whatever the key", async () => {
  const fx = seed();
  await engine.nextCell(fx, "o/r", opts(fx), "claim");
  const h = handlers(fx, envOf({ ADMIN_TOKEN: KEY }));
  fx.calls.length = 0;
  const before = state(fx);
  for (const session of [undefined, "", "wrong", KEY]) {
    assert.match(await h.takeover({ cell_id: "C-000", steward_session: session, admin_key: KEY }), /^NOT_STEWARD/);
    assert.match(await h.publish_plan({ cells: [{ id: "C-900", yaml: CELL("C-900") }], steward_session: session, admin_key: KEY }), /^NOT_STEWARD/);
  }
  assert.equal(state(fx), before);
  assert.deepEqual(writes(fx), []);
});

test("a live steward_session lets takeover through", async () => {
  const fx = seed();
  await engine.nextCell(fx, "o/r", opts(fx), "claim");
  const { h, session } = await stewardRig(fx);
  const out = await h.takeover({ cell_id: "C-000", steward_session: session });
  assert.match(out, /^RESUME C-000 base=/);
});

test("a live steward_session lets publish_plan through (one new cell yaml)", async () => {
  const fx = seed();
  const { h, session } = await stewardRig(fx);
  const before = fx.commits.size;
  const out = await h.publish_plan({ cells: [{ id: "C-900", yaml: CELL("C-900") }], steward_session: session });
  assert.match(out, /^OK published 1 cell\(s\): C-900/);
  assert.equal(fx.commits.size - before, 1);
  assert.ok(Object.keys(fx.trees.get(fx.commits.get(fx.refs.get("main")!)!.tree)!).includes("cells/C-900.yaml"));
});

test("a non-admin tool (ready_cells) works with no key, even with ADMIN_TOKEN unset", async () => {
  const fx = seed();
  for (const env of [envOf(), envOf({ ADMIN_TOKEN: KEY })]) {
    const out = await handlers(fx, env).ready_cells({});
    assert.match(out, /C-000/);
    assert.doesNotMatch(out, /^ADMIN_/);
  }
  assert.deepEqual(writes(fx), []);
});

test("a repo outside ALLOWED_REPOS is refused with the existing text and touches nothing", async () => {
  const fx = seed();
  const env = envOf({ DEFAULT_REPO: undefined, ALLOWED_REPOS: "o/r", ADMIN_TOKEN: KEY });
  const expected = engine.resolveRepo(env, "evil/x");
  assert.ok("error" in expected);
  const h = handlers(fx, env);
  fx.calls.length = 0;
  assert.equal(await h.ready_cells({ repo: "evil/x" }), (expected as { error: string }).error);
  assert.equal(await h.takeover({ repo: "evil/x", cell_id: "C-000", admin_key: KEY }), (expected as { error: string }).error);
  assert.deepEqual(fx.calls, []);
});

test("cell_signal heartbeat reaches the engine, needs no admin key, and is repo-checked", async () => {
  const fx = seed();
  const claimed = await engine.nextCell(fx, "o/r", opts(fx), "claim");
  const base = /base=([0-9a-f]{7})/.exec(claimed)![1];
  const h = handlers(fx, envOf({ ADMIN_TOKEN: KEY })); // admin configured, no key passed: must still work
  fx.calls.length = 0;
  const out = await h.cell_signal({ cell_id: "C-000", base, kind: "heartbeat" });
  assert.match(out, /^ok [0-9a-f]{7} \(next base=/);
  assert.ok(writes(fx).includes("commitEmpty"));
  assert.match(await h.cell_signal({ cell_id: "C-000", base, kind: "heartbeat" }), /^CONFLICT/); // stale base is fenced
  const env = envOf({ DEFAULT_REPO: undefined, ALLOWED_REPOS: "o/r" });
  const expected = engine.resolveRepo(env, "evil/x") as { error: string };
  fx.calls.length = 0;
  assert.equal(await handlers(fx, env).cell_signal({ repo: "evil/x", cell_id: "C-000", base, kind: "heartbeat" }), expected.error);
  assert.deepEqual(fx.calls, []);
});

test("takeover with handoff keeps the Steward gate: no session, no write; live session releases", async () => {
  const fx = seed();
  await engine.nextCell(fx, "o/r", opts(fx), "claim");
  const { h, session } = await stewardRig(fx, { ADMIN_TOKEN: KEY });
  fx.calls.length = 0;
  const before = state(fx);
  for (const bad of [undefined, "wrong"]) {
    assert.match(await h.takeover({ cell_id: "C-000", handoff: true, clear_feedback: true, steward_session: bad, admin_key: KEY }), /^NOT_STEWARD/);
  }
  assert.equal(state(fx), before);
  assert.deepEqual(writes(fx), []);
  const tipBefore = fx.refs.get("cell/C-000");
  const out = await h.takeover({ cell_id: "C-000", handoff: true, steward_session: session });
  assert.doesNotMatch(out, /^ADMIN_|^NOT_STEWARD|^ERROR/);
  assert.notEqual(fx.refs.get("cell/C-000"), tipBefore); // handoff wrote a release commit
});

test("next_cell with wait_seconds 0 (or absent) behaves like the plain claim", async () => {
  const plain = await engine.nextCell(seed(), "o/r", opts(seed()), "claim");
  for (const args of [{}, { wait_seconds: 0 }]) {
    const fx = seed();
    const out = await handlers(fx, envOf()).next_cell(args);
    assert.match(out, /^CLAIMED C-000 /);
    assert.equal(out.split("\n")[0].replace(/base=\w+/, ""), plain.split("\n")[0].replace(/base=\w+/, ""));
  }
});
