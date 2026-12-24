import assert from "node:assert/strict";
import { test } from "node:test";
import { COOKIE, makeSession } from "../src/panel/auth.ts";
import { handleOwnerRoute } from "../src/panel/owner_routes.ts";

const OWN = "abbashaji/panel";
const OTHER = "abbashaji/other";
const KEY = "admin-secret";
const base = { PANEL_TOKEN: "panel-secret", ADMIN_TOKEN: KEY, ALLOWED_REPOS: `${OWN},${OTHER}`, GITHUB_TOKEN: "gh-token" };
const opts: any = { mainBranch: "main", historyPages: 5, now: () => 0, sleep: async () => {}, uuid: () => "u" };

async function upgrade(vars: Record<string, string>, repo: string, key = KEY) {
  const env: any = { ...base, ...vars };
  const calls: any[] = [];
  const handlers = {
    init_blueprint: async (args: any) => {
      calls.push(args);
      return "OK upgraded";
    },
  };
  const req = new Request("https://panel.test/panel/api/init-blueprint", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: `${COOKIE}=${await makeSession(env)}` },
    body: JSON.stringify({ repo, upgrade: true, admin_key: key }),
  });
  const res = await handleOwnerRoute(req, env, "/panel/api/init-blueprint", { handlers, opts });
  assert.ok(res, "route must be owned");
  return { status: res.status, body: (await res.json()) as any, calls };
}

function assertRefused(r: Awaited<ReturnType<typeof upgrade>>) {
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, false);
  assert.match(r.body.result, /^REFUSED: /);
  assert.equal(r.calls.length, 0);
}

test("upgrade of BUILD_REPO is refused, case ignored", async () => {
  assertRefused(await upgrade({ BUILD_REPO: "AbbasHaji/Panel", DEFAULT_REPO: OTHER }, OWN));
});

test("without BUILD_REPO the upgrade of DEFAULT_REPO is refused", async () => {
  assertRefused(await upgrade({ DEFAULT_REPO: OWN }, OWN));
});

test("another repo still upgrades", async () => {
  const r = await upgrade({ BUILD_REPO: OWN, DEFAULT_REPO: OTHER }, OTHER);
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.calls.length, 1);
  assert.equal(r.calls[0].upgrade, true);
});

test("a wrong admin key is still 403", async () => {
  const r = await upgrade({ BUILD_REPO: OWN }, OWN, "nope");
  assert.equal(r.status, 403);
  assert.equal(r.calls.length, 0);
});
