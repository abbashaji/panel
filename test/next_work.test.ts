// next_work.test.ts (C-162): next_work, the PROJECT block, the constant prompt and the NO_CLAIM answer.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { McpServer } from "@modelcontextprotocol/server";

import * as engine from "../src/engine.ts";
import { CONSTANT_PROMPT, NO_CLAIM_TEXT } from "../src/prompt.ts";
import { buildServer, healToolHandlers, stewardToolHandlers, toolHandlers, type Env } from "../src/tools.ts";
import { FakeGitHub } from "./fakegh.ts";

beforeEach(() => engine.clearPlanCache());

const NL = String.fromCharCode(10);
const lines = (...l: string[]) => l.join(NL) + NL;
const CELL = (id: string) =>
  lines(`id: ${id}`, "title: t", "goal: g", "provides:", `  - "src/${id}.py: def f()"`, `allowed_paths: [src/${id}.py]`, `outputs: [src/${id}.py]`, "acceptance:", `  - cmd: "true"`);
const BLUEPRINT = lines("project: demo", "lease_minutes: 60");

const ALICE = { name: "alice", repos: ["o/r"] };
const BOB = { name: "bob", repos: ["o/r"] };

function seed(extra: Record<string, string> = {}, blueprint = BLUEPRINT): FakeGitHub {
  const fx = new FakeGitHub();
  fx.commit("main", { "blueprint.yaml": blueprint, "cells/C-001.yaml": CELL("C-001"), "cells/C-002.yaml": CELL("C-002"), ...extra }, "plan");
  return fx;
}

function fakeKv(): any {
  const m = new Map<string, string>();
  return {
    get: async (k: string) => m.get(k) ?? null,
    put: async (k: string, v: string) => {
      m.set(k, v);
    },
    delete: async (k: string) => {
      m.delete(k);
    },
  };
}

const opts = (fx: FakeGitHub): engine.EngineOptions => {
  let n = 0;
  return { mainBranch: "main", historyPages: 5, now: () => fx.clock, sleep: async (ms) => fx.tick(ms), uuid: () => `u${++n}` };
};
const envOf = (): Env => ({ GITHUB_TOKEN: "t", DEFAULT_REPO: "o/r", OAUTH_KV: fakeKv() }) as Env;
const first = (reply: string) => reply.split(NL)[0];

test("next_work takes no arguments: identity comes from the grant, the reply starts with CLAIMED and the id", async () => {
  const fx = seed();
  const env = envOf();
  const h = toolHandlers(env, opts(fx), () => fx, ALICE);
  const reply = await h.next_work({ who: "mallory", repo: "evil/x" });
  assert.ok(first(reply).startsWith("CLAIMED C-001 base="), first(reply));
  assert.ok(first(reply).includes(" repo=o/r "), first(reply));
  assert.equal(await (env.OAUTH_KV as any).get("holder:o/r:C-001"), "alice");
});

test("a repeat call resumes her claim; another teammate gets the next cell", async () => {
  const fx = seed();
  const env = envOf();
  const alice = toolHandlers(env, opts(fx), () => fx, ALICE);
  await alice.next_work({});
  assert.ok(first(await alice.next_work({})).startsWith("RESUME C-001 base="));
  const bob = toolHandlers(env, opts(fx), () => fx, BOB);
  assert.ok(first(await bob.next_work({})).startsWith("CLAIMED C-002 base="));
});

test("a grant for another repository claims nothing and writes nothing", async () => {
  const fx = seed();
  const h = toolHandlers(envOf(), opts(fx), () => fx, { name: "carol", repos: ["x/y"] });
  fx.calls.length = 0;
  const reply = await h.next_work({});
  assert.ok(reply.startsWith("NONE_READY"), reply);
  assert.deepEqual(fx.calls.filter((c) => ["commitEmpty", "createBranch", "fastForward"].includes(c)), []);
});

test("a malformed grant is refused", async () => {
  const fx = seed();
  const h = toolHandlers(envOf(), opts(fx), () => fx, { name: "", repos: 3 });
  assert.ok((await h.next_work({})).startsWith("NOT_AUTHORIZED"));
});

test("every claim carries the PROJECT block under the first line, context files included", async () => {
  const bp = lines("project: demo", "lease_minutes: 60", "context:", "  - docs/charter.md");
  const fx = seed({ "docs/charter.md": lines("# Charter", "Build the thing.") }, bp);
  const h = toolHandlers(envOf(), opts(fx), () => fx, ALICE);
  const reply = await h.next_work({});
  const lns = reply.split(NL);
  assert.ok(lns[0].startsWith("CLAIMED C-001 "));
  assert.equal(lns[2], "PROJECT");
  assert.ok(reply.includes('file "docs/charter.md"'));
  assert.ok(reply.includes("> Build the thing."));
  assert.ok(reply.includes("id: C-001"), "the cell follows the block");
});

test("next_cell stays as an alias with its arguments and carries the PROJECT block", async () => {
  const fx = seed();
  const env = envOf();
  const h = toolHandlers(env, opts(fx), () => fx, ALICE);
  const reply = await h.next_cell({ who: "dana", cell_id: "C-002" });
  assert.ok(first(reply).startsWith("CLAIMED C-002 base="), first(reply));
  assert.ok(reply.includes(NL + "PROJECT" + NL));
  assert.equal(await (env.OAUTH_KV as any).get("holder:o/r:C-002"), "dana");
});

test("the constant prompt lives in one place and the tool descriptions name next_work first", () => {
  assert.equal(CONSTANT_PROMPT, "Call next_work and follow it.");
  const seen = new Map<string, any>();
  const proto = McpServer.prototype as any;
  const original = proto.registerTool;
  proto.registerTool = function (this: unknown, name: string, config: any, cb: unknown) {
    seen.set(name, config);
    return original.call(this, name, config, cb);
  };
  try {
    buildServer(envOf(), () => new FakeGitHub());
  } finally {
    proto.registerTool = original;
  }
  assert.match(String(seen.get("next_work").description), /first call/);
  assert.deepEqual(Object.keys(seen.get("next_work").inputSchema ?? {}), []);
  assert.match(String(seen.get("next_cell").description), /next_work/);
});

test("tools that act on a claimed cell answer NO_CLAIM: call next_work without a claim; the others are exempt", async () => {
  assert.equal(NO_CLAIM_TEXT, "NO_CLAIM: call next_work");
  const fx = seed();
  const env = envOf();
  const h = toolHandlers(env, opts(fx), () => fx, ALICE);
  const heal = healToolHandlers(env, opts(fx), () => fx);
  const steward = stewardToolHandlers(env, opts(fx), () => fx);
  fx.calls.length = 0;
  for (const name of ["apply_changes", "submit_cell", "preflight", "ci_result", "cell_signal"]) assert.equal(await h[name]({}), NO_CLAIM_TEXT, name);
  for (const name of ["cell_note", "cell_sync", "cell_clear", "cell_fix"]) assert.equal(await heal[name]({}), NO_CLAIM_TEXT, name);
  assert.deepEqual(fx.calls, [], "the guard answers before anything is read or written");
  assert.match(await h.ready_cells({}), /C-001/);
  assert.ok((await h.read_files({ files: [{ path: "blueprint.yaml" }] })).includes("project: demo"));
  assert.notEqual(await heal.cell_help({}), NO_CLAIM_TEXT);
  assert.match(await h.takeover({}), /^NOT_STEWARD/);
  assert.match(await h.publish_plan({ cells: [] }), /^NOT_STEWARD/);
  assert.match(await steward.steward_note({ cell_id: "C-001", note: "x" }), /^NOT_STEWARD/);
  assert.notEqual(await h.apply_changes({ cell_id: "C-001", base: "abcdef0", message: "m", next: "n", ops: [] }), NO_CLAIM_TEXT);
});
