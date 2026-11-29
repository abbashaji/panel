// POST /panel/webhook: signature check, size limit, repo policy, which events bump the hub.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

import { handlePanelRequest } from "../src/panel/router.ts";
import { MAX_WEBHOOK_BODY } from "../src/panel/webhook.ts";
import type { PanelEnv } from "../src/panel/types.ts";

const SECRET = "hook-secret";
const ctx = {} as ExecutionContext;

function setup(over: Record<string, unknown> = {}) {
  const bumps: string[] = [];
  const ns = {
    idFromName: (n: string) => n,
    get: (id: string) => ({
      fetch: async () => {
        bumps.push(id);
        return new Response("{}");
      },
    }),
  };
  const env = { DEFAULT_REPO: "o/r", PANEL_HUB: ns, GITHUB_WEBHOOK_SECRET: SECRET, ...over } as unknown as PanelEnv;
  return { env, bumps };
}

const sign = (body: string, secret = SECRET) => `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
const payload = (name = "o/r") => JSON.stringify({ repository: { full_name: name } });

async function post(env: PanelEnv, event: string, body: string, signature: string | null = sign(body)): Promise<Response> {
  const headers: Record<string, string> = { "content-type": "application/json", "x-github-event": event };
  if (signature !== null) headers["x-hub-signature-256"] = signature;
  return (await handlePanelRequest(new Request("https://w.test/panel/webhook", { method: "POST", headers, body }), env, ctx))!;
}

test("a validly signed event bumps the repo, without a cookie", async () => {
  for (const event of ["push", "pull_request", "create", "delete", "workflow_run", "check_suite"]) {
    const { env, bumps } = setup();
    assert.equal((await post(env, event, payload())).status, 200);
    assert.deepEqual(bumps, ["o/r"], event);
  }
});

test("ping answers 200 and other events 202, neither bumps", async () => {
  const { env, bumps } = setup();
  assert.equal((await post(env, "ping", "{}")).status, 200);
  assert.equal((await post(env, "issues", payload())).status, 202);
  assert.deepEqual(bumps, []);
});

test("a wrong or missing signature is 401", async () => {
  const { env, bumps } = setup();
  const body = payload();
  for (const sig of [null, "", "sha256=00", sign(body, "other"), sign(body + " ")]) {
    assert.equal((await post(env, "push", body, sig)).status, 401);
  }
  assert.deepEqual(bumps, []);
});

test("without GITHUB_WEBHOOK_SECRET the route is 404", async () => {
  const { env, bumps } = setup({ GITHUB_WEBHOOK_SECRET: undefined });
  assert.equal((await post(env, "push", payload())).status, 404);
  assert.deepEqual(bumps, []);
});

test("an unknown repo or a missing name answers 200 and does not bump", async () => {
  const { env, bumps } = setup();
  assert.equal((await post(env, "push", payload("evil/x"))).status, 200);
  assert.equal((await post(env, "push", "{}")).status, 200);
  assert.deepEqual(bumps, []);
});

test("a body over 1 MB is refused", async () => {
  const { env, bumps } = setup();
  assert.equal((await post(env, "push", "x".repeat(MAX_WEBHOOK_BODY + 1))).status, 413);
  assert.deepEqual(bumps, []);
});
