import assert from "node:assert/strict";
import { test } from "node:test";
import { makeSession, COOKIE } from "../src/panel/auth.ts";
import { buildInfo } from "../src/panel/build_info.ts";
import { handlePanelRequest } from "../src/panel/router.ts";

const vars = {
  BUILD_VERSION: "v1.2.0-3-gabc1234",
  BUILD_COMMIT: "abc1234def5678abc1234def5678abc1234def56",
  BUILD_TIME: "2026-12-24T10:00:00Z",
  BUILD_REPO: "owner/name",
};
const stamped = { version: vars.BUILD_VERSION, commit: vars.BUILD_COMMIT, built_at: vars.BUILD_TIME, repo: vars.BUILD_REPO };
const empty = { version: null, commit: null, built_at: null, repo: null };
const env = { PANEL_TOKEN: "test-panel-token", ...vars } as any;

async function call(method: string, authed: boolean): Promise<Response> {
  const headers: Record<string, string> = authed ? { cookie: `${COOKIE}=${await makeSession(env)}` } : {};
  const res = await handlePanelRequest(new Request("https://w.example/panel/api/build", { method, headers }), env, {} as any);
  assert.ok(res);
  return res;
}

test("all four vars set", () => {
  assert.deepEqual(buildInfo(vars), stamped);
});

test("unset or empty vars are null", () => {
  assert.deepEqual(buildInfo({}), empty);
  assert.deepEqual(buildInfo({ BUILD_VERSION: "", BUILD_COMMIT: "", BUILD_TIME: "", BUILD_REPO: "" }), empty);
});

test("GET /panel/api/build needs panel auth", async () => {
  assert.equal((await call("GET", false)).status, 401);
  assert.equal((await call("POST", false)).status, 401);
});

test("GET /panel/api/build returns the stamp without any outgoing call", async (t) => {
  const fetchMock = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("no outgoing call expected");
  });
  const res = await call("GET", true);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.deepEqual(await res.json(), stamped);
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("other methods get 405", async () => {
  for (const method of ["POST", "PUT", "DELETE"]) {
    const res = await call(method, true);
    assert.equal(res.status, 405, method);
    assert.equal(res.headers.get("allow"), "GET");
  }
});
