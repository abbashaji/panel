// No connector tool schema contains admin_key, and no handler honours it.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

import * as engine from "../src/engine.ts";
import { buildServer, healToolHandlers, stewardToolHandlers, toolHandlers, type Env } from "../src/tools.ts";
import { FakeGitHub } from "./fakegh.ts";

const KEY = "owner-secret-4f9a1c";

beforeEach(() => engine.clearPlanCache());

const envOf = (): Env => ({ GITHUB_TOKEN: "t", DEFAULT_REPO: "o/r", ADMIN_TOKEN: KEY }) as Env;
const opts = (fx: FakeGitHub): engine.EngineOptions => {
  let n = 0;
  return { mainBranch: "main", historyPages: 1, now: () => fx.clock, sleep: async () => {}, uuid: () => `u${++n}` };
};

/** Every definition buildServer registers, captured at registerTool. */
function definitions(): Map<string, any> {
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
  return seen;
}

test("no tool has admin_key in its input schema or description", () => {
  const defs = definitions();
  const fx = new FakeGitHub();
  const names = [toolHandlers, stewardToolHandlers, healToolHandlers].flatMap((make) => Object.keys(make(envOf(), opts(fx), () => fx)));
  assert.deepEqual([...defs.keys()].sort(), names.sort());
  for (const [name, def] of defs) {
    const schema = JSON.stringify(z.toJSONSchema(z.object(def.inputSchema)));
    assert.ok(!schema.includes("admin_key"), `${name}: input schema`);
    assert.ok(!String(def.description).includes("admin_key"), `${name}: description`);
  }
});

test("handlers ignore admin_key: the right key without a session is refused and writes nothing", async () => {
  const fx = new FakeGitHub();
  fx.commit("main", { "blueprint.yaml": "project: demo\nlease_minutes: 60\n" }, "plan");
  const cells = toolHandlers(envOf(), opts(fx), () => fx);
  const steward = stewardToolHandlers(envOf(), opts(fx), () => fx);
  const before = JSON.stringify({ refs: [...fx.refs].sort(), commits: fx.commits.size });
  const replies = [
    await cells.publish_plan({ admin_key: KEY, cells: [{ id: "C-900", yaml: "id: C-900\n" }] }),
    await cells.takeover({ admin_key: KEY, cell_id: "C-000", force: true }),
    await steward.steward_next({ admin_key: KEY }),
    await steward.steward_note({ admin_key: KEY, cell_id: "C-000", note: "x" }),
    await steward.steward_release({ admin_key: KEY, session: "steward-u1", handoff: true }),
  ];
  for (const reply of replies) assert.match(reply, /^NOT_STEWARD/);
  assert.equal(JSON.stringify({ refs: [...fx.refs].sort(), commits: fx.commits.size }), before);
});
