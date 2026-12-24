import assert from "node:assert/strict";
import { test } from "node:test";
import type { GitHubApi } from "../src/api.ts";
import { KIT_VERSION } from "../src/kit.ts";
import { COOKIE, makeSession } from "../src/panel/auth.ts";
import { handlePanelRequest } from "../src/panel/router.ts";
import { FakeGitHub } from "./fakegh.ts";

const FILE = ".github/blueprint-kit.version";
const kit = String(KIT_VERSION);
const OWN = "o/panel";
const OLD = "o/old";
const KEY = "admin-secret";
const WRITES = new Set(["putFile", "commitFiles", "commitEmpty", "createBranch", "fastForward", "mergeBranch", "createPr", "dispatch", "rerunFailed", "moveTag"]);
const opts: any = { mainBranch: "main", historyPages: 5, now: () => 0, sleep: async () => {}, uuid: () => "u" };

/** One api over one in-memory repository per name; every write is recorded. No network. */
function setup() {
  const repos: Record<string, FakeGitHub> = { [OWN]: new FakeGitHub(), [OLD]: new FakeGitHub() };
  for (const gh of Object.values(repos)) gh.commit("main", { [FILE]: "0-old\n" }, "seed");
  const writes: string[] = [];
  const api = new Proxy({ listRepos: async () => Object.keys(repos) } as any, {
    get(target, name: string) {
      if (name in target) return target[name];
      if (typeof (FakeGitHub.prototype as any)[name] !== "function") return undefined;
      return (repo: string, ...args: unknown[]) => {
        if (WRITES.has(name)) writes.push(`${name} ${repo}`);
        return (repos[repo] as any)[name](repo, ...args);
      };
    },
  }) as GitHubApi;
  const env: any = {
    PANEL_TOKEN: "panel-secret",
    ADMIN_TOKEN: KEY,
    ALLOWED_REPOS: `${OWN},${OLD}`,
    DEFAULT_REPO: OLD,
    BUILD_REPO: OWN,
  };

  async function call(path: string, body?: unknown) {
    const req = new Request(`https://panel.test${path}`, {
      method: body ? "POST" : "GET",
      headers: { "content-type": "application/json", cookie: `${COOKIE}=${await makeSession(env)}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    const res = await handlePanelRequest(req, env, { waitUntil() {}, passThroughOnException() {} } as any, { api, opts });
    assert.ok(res, "the router must own the path");
    assert.equal(res.status, 200);
    return (await res.json()) as any;
  }
  const list = async () => {
    const out = await call("/panel/api/projects");
    return Object.fromEntries(out.projects.map((p: any) => [p.repo, p]));
  };
  const upgrade = (repo: string) => call("/panel/api/init-blueprint", { repo, upgrade: true, admin_key: KEY });
  return { repos, writes, list, upgrade };
}

test("an outdated project is listed, upgraded through the router and then listed as current", async () => {
  const { repos, list, upgrade } = setup();
  const before = await list();
  assert.deepEqual(before[OLD], { repo: OLD, installed: "0-old", current: false, self: false });

  const res = await upgrade(OLD);
  assert.equal(res.ok, true, res.result);
  assert.equal(repos[OLD].file("main", FILE)?.trim(), kit);

  const after = await list();
  assert.deepEqual(after[OLD], { repo: OLD, installed: kit, current: true, self: false });
});

test("upgrading the Panel's own repository is refused and writes nothing", async () => {
  const { repos, writes, list, upgrade } = setup();
  const tip = repos[OWN].refs.get("main");

  const res = await upgrade(OWN);
  assert.equal(res.ok, false);
  assert.match(res.result, /^REFUSED: /);
  assert.deepEqual(writes, []);
  assert.equal(repos[OWN].refs.get("main"), tip);

  const after = await list();
  assert.deepEqual(after[OWN], { repo: OWN, installed: "0-old", current: false, self: true });
});
