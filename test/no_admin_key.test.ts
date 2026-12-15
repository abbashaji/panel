// no_admin_key.test.ts (C-148): no connector tool takes, mentions or reads admin_key (design brief 4.8 and 8).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/server";
import { buildServer, healToolHandlers, stewardToolHandlers, toolHandlers, engineOptions, type Env } from "../src/tools.ts";
import { SERVER_INSTRUCTIONS } from "../src/protocol.ts";

const KEY = "owner-secret-key-123";
const env = { MCP_AUTH_TOKEN: "m", ADMIN_TOKEN: KEY, GITHUB_TOKEN: "g", DEFAULT_REPO: "o/r", ALLOWED_REPOS: "o/r" } as unknown as Env;
const touched: string[] = [];
const stubApi: any = new Proxy({}, { get: (_t, p) => { touched.push(String(p)); return () => { throw new Error("api used"); }; } });
const apiFactory: any = () => stubApi;

/** Every tool definition buildServer registers, captured at registration (name + config). */
function toolDefinitions(): { name: string; config: any }[] {
  const tools: { name: string; config: any }[] = [];
  const proto = McpServer.prototype as any;
  const orig = proto.registerTool;
  proto.registerTool = function (name: string, config: any) {
    tools.push({ name, config });
    return undefined;
  };
  try {
    buildServer(env, apiFactory);
  } finally {
    proto.registerTool = orig;
  }
  return tools;
}

function schemaOf(config: any): string {
  const s = config?.inputSchema ?? {};
  const shape: Record<string, any> = s && typeof s.shape === "object" ? s.shape : s;
  return JSON.stringify({
    title: config?.title,
    description: config?.description,
    keys: Object.keys(shape),
    params: Object.entries(shape).map(([k, v]) => [k, (v as any)?.description]),
  });
}

test("all connector tool definitions are enumerated", () => {
  const names = toolDefinitions().map((t) => t.name);
  for (const n of ["next_cell", "publish_plan", "takeover", "init_blueprint", "steward_next", "steward_note", "steward_release", "cell_help", "cell_fix"]) {
    assert.ok(names.includes(n), `${n} is registered`);
  }
});

test("no tool input schema or description contains admin_key", () => {
  for (const t of toolDefinitions()) {
    assert.ok(!/admin_key/i.test(schemaOf(t.config)), `${t.name} mentions admin_key`);
  }
});

test("the server instructions do not mention admin_key", () => {
  assert.ok(!/admin_key/i.test(SERVER_INSTRUCTIONS));
});

test("the tool modules do not read admin_key", () => {
  for (const f of ["../src/tools.ts", "../src/protocol.ts"]) {
    assert.ok(!/admin_key/i.test(readFileSync(new URL(f, import.meta.url), "utf8")), `${f} mentions admin_key`);
  }
});

test("handlers ignore a key passed anyway: privileged tools stay closed and touch nothing", async () => {
  const opts = engineOptions(env);
  const h: Record<string, (a: any) => Promise<string>> = {
    ...toolHandlers(env, opts, apiFactory),
    ...stewardToolHandlers(env, opts, apiFactory),
    ...healToolHandlers(env, opts, apiFactory),
  };
  for (const name of ["publish_plan", "takeover", "steward_next", "steward_note", "steward_release"]) {
    const reply = await h[name]({ repo: "o/r", admin_key: KEY, cell_id: "C-001", cells: [], note: "x", force: true });
    assert.ok(reply.startsWith("NOT_STEWARD"), `${name} answered: ${reply}`);
    assert.ok(!reply.includes(KEY), `${name} echoed the key`);
  }
  assert.deepEqual(touched, [], "the GitHub client was never used");
});
