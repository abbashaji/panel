import assert from "node:assert/strict";
import { test } from "node:test";
import type { GitHubApi } from "../src/api.ts";
import { KIT_VERSION } from "../src/kit.ts";
import { listProjects } from "../src/panel/projects.ts";
import type { PanelEnv } from "../src/panel/types.ts";

const FILE = ".github/blueprint-kit.version";
const kit = String(KIT_VERSION);
const env = (extra: Record<string, string> = {}) =>
  ({ ALLOWED_REPOS: "o/*", DEFAULT_REPO: "o/a", ...extra }) as unknown as PanelEnv;

/** Only the two reads the route needs; any write would throw because the method does not exist. */
function fake(listed: string[], versions: Record<string, string | Error>) {
  const reads: string[] = [];
  const api = {
    listRepos: async () => listed,
    readFiles: async (repo: string, ref: string, paths: string[]) => {
      assert.equal(ref, "main");
      assert.deepEqual(paths, [FILE]);
      reads.push(repo);
      const v = versions[repo];
      if (v instanceof Error) throw v;
      return { [FILE]: v ?? null };
    },
  } as unknown as GitHubApi;
  return { api, reads };
}

test("lists installed repos with current and self; leaves out the rest without error text", async () => {
  const { api } = fake(["o/a", "o/old", "o/none", "o/broken", "other/x"], {
    "o/a": `${kit}\n`,
    "o/old": "0-old\n",
    "o/broken": new Error("secret github text"),
    "other/x": kit,
  });
  const out = await listProjects(env({ BUILD_REPO: "O/A" }), api);
  assert.deepEqual(out, {
    kit_version: kit,
    projects: [
      { repo: "o/a", installed: kit, current: true, self: true },
      { repo: "o/old", installed: "0-old", current: false, self: false },
    ],
    truncated: false,
  });
});

test("reads at most 30 repos and says more exist", async () => {
  const names = Array.from({ length: 40 }, (_, i) => `o/r${i}`);
  const { api, reads } = fake(names, Object.fromEntries(names.map((n) => [n, kit])));
  const out = await listProjects(env({ DEFAULT_REPO: "o/r0" }), api);
  assert.equal(reads.length, 30);
  assert.equal(out.projects.length, 30);
  assert.equal(out.truncated, true);
});

test("a failed repo listing still reads the default repo", async () => {
  const { api } = fake([], { "o/a": kit });
  api.listRepos = async () => {
    throw new Error("nope");
  };
  const out = await listProjects(env(), api);
  assert.deepEqual(out.projects.map((p) => p.repo), ["o/a"]);
});
