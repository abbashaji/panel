import { test } from "node:test";
import assert from "node:assert/strict";

import type { EngineOptions } from "../src/common.ts";
import { handlePanelAction } from "../src/panel/actions.ts";
import { makeSession } from "../src/panel/auth.ts";
import { buildPanelState, clearPanelCache } from "../src/panel/state.ts";
import { toolHandlers } from "../src/tools.ts";
import { FakeGitHub } from "./fakegh.ts";

const REPO = "o/r";
const ADMIN = "admin-key-for-tests";

function cell(n: number, extra = ""): { id: string; yaml: string } {
  const id = `C-00${n}`;
  const yaml = [
    `id: ${id}`,
    `title: Cell ${n}`,
    "goal: do it",
    `allowed_paths: [src/f${n}.ts]`,
    `outputs: [src/f${n}.ts]`,
    "acceptance:",
    "  - cmd: 'true'",
    extra,
  ].join("\n");
  return { id, yaml };
}

function memoryKv() {
  const m = new Map<string, string>();
  return {
    get: async (k: string) => m.get(k) ?? null,
    put: async (k: string, v: string) => void m.set(k, v),
    delete: async (k: string) => void m.delete(k),
    list: async ({ prefix = "" }: { prefix?: string } = {}) => ({
      keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })),
      list_complete: true,
    }),
  };
}

test("propose, list, publish, then propose and reject", async (t) => {
  t.mock.method(globalThis, "fetch", async () => {
    throw new Error("no network in this test");
  });
  clearPanelCache();

  const gh = new FakeGitHub();
  gh.commit("main", { "blueprint.yaml": "main_branch: main\n" }, "init blueprint");
  const opts: EngineOptions = { mainBranch: "main", historyPages: 1, now: () => gh.clock, sleep: async () => {}, uuid: () => "u" };
  const env = {
    GITHUB_TOKEN: "t",
    DEFAULT_REPO: REPO,
    ALLOWED_REPOS: REPO,
    ADMIN_TOKEN: ADMIN,
    PANEL_TOKEN: "panel-token-for-tests",
    OAUTH_KV: memoryKv(),
  } as any;
  const tools = toolHandlers(env, opts, () => gh);
  const cookie = `bp_panel=${await makeSession(env)}`;

  const state = () => buildPanelState(env, REPO, { api: gh, opts });
  const act = async (action: "publish" | "reject", wave: string, treeSha: string) => {
    const path = `/panel/api/proposals/${action}`;
    const req = new Request(`https://panel.test${path}`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ repo: REPO, wave, tree_sha: treeSha, admin_key: ADMIN }),
    });
    const res = await handlePanelAction(req, env, {} as ExecutionContext, path, { api: gh, opts });
    assert.ok(res);
    return { status: res.status, body: (await res.json()) as any };
  };

  // Propose: files under proposals/ only.
  const first = await tools.propose_plan({ repo: REPO, title: "First plan", cells: [cell(1), cell(2, "after: [C-001]")] });
  assert.match(first, /^OK proposed chat-c-001: C-001, C-002\./);
  assert.ok(gh.file("main", "proposals/chat-c-001/PROPOSAL.md"));
  assert.equal(gh.file("main", "cells/C-001.yaml"), undefined);

  const proposed = (await state()).proposals?.find((p) => p.wave === "chat-c-001");
  assert.ok(proposed);
  assert.equal(proposed.status, "proposed");
  assert.equal(proposed.title, "First plan");

  // Publish: the proposal becomes cells.
  const published = await act("publish", proposed.wave, proposed.tree_sha);
  assert.equal(published.status, 200, JSON.stringify(published.body));
  assert.equal(published.body.ok, true);
  assert.ok(gh.file("main", "cells/C-001.yaml"));
  assert.ok(gh.file("main", "cells/C-002.yaml"));
  const afterPublish = await state();
  assert.deepEqual(afterPublish.cells.map((c) => c.id), ["C-001", "C-002"]);
  assert.equal(afterPublish.proposals?.find((p) => p.wave === "chat-c-001")?.status, "published");

  // A second proposal is removed by reject and creates no cell.
  const second = await tools.propose_plan({ repo: REPO, title: "Second plan", cells: [cell(3)] });
  assert.match(second, /^OK proposed chat-c-003: C-003\./);
  const waiting = (await state()).proposals?.find((p) => p.wave === "chat-c-003");
  assert.ok(waiting);
  assert.equal(waiting.status, "proposed");

  const rejected = await act("reject", waiting.wave, waiting.tree_sha);
  assert.equal(rejected.status, 200, JSON.stringify(rejected.body));
  assert.equal(rejected.body.ok, true);
  assert.equal(gh.file("main", "proposals/chat-c-003/PROPOSAL.md"), undefined);
  assert.equal(gh.file("main", "proposals/chat-c-003/C-003.yaml"), undefined);
  assert.equal(gh.file("main", "cells/C-003.yaml"), undefined);
  const last = await state();
  assert.equal(last.proposals?.some((p) => p.wave === "chat-c-003"), false);
  assert.deepEqual(last.cells.map((c) => c.id), ["C-001", "C-002"]);
});
