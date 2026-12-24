import { test } from "node:test";
import assert from "node:assert/strict";

import type { GitHubApi, TreeEntry } from "../src/api.ts";
import type { EngineOptions } from "../src/common.ts";
import { proposePlan } from "../src/propose.ts";

const opts: EngineOptions = { mainBranch: "main", historyPages: 1, now: () => 0, sleep: async () => {}, uuid: () => "u" };

function cell(id: string, extra = ""): { id: string; yaml: string } {
  const n = id.slice(2);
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

interface FakeOptions {
  proposals?: Record<string, string> | null; // null = the api has no proposalsTree
  ff?: "ok" | "not_ff";
}

function fake(o: FakeOptions = {}) {
  const commits: TreeEntry[][] = [];
  const moved: string[] = [];
  const api: Record<string, unknown> = {
    snapshot: async () => ({
      mainOid: "main1",
      mainTreeOid: "tree1",
      cellFiles: { "C-001.yaml": cell("C-001").yaml },
      blueprint: "main_branch: main\n",
      branches: {},
      subjects: [],
      historyComplete: true,
    }),
    branchTip: async () => ({ oid: "main1", treeOid: "tree1", committedDate: "" }),
    commitFiles: async (_repo: string, _parent: string, _tree: string, entries: TreeEntry[]) => {
      commits.push(entries);
      return "new1";
    },
    fastForward: async (_repo: string, branch: string, oid: string) => {
      if ((o.ff ?? "ok") === "ok") moved.push(`${branch}:${oid}`);
      return o.ff ?? "ok";
    },
  };
  if (o.proposals !== null) {
    api.proposalsTree = async () => ({ treeSha: "p", files: o.proposals ?? {}, waveShas: {} });
  }
  return { api: api as unknown as GitHubApi, commits, moved };
}

function waiting(count: number, from = 100): Record<string, string> {
  const files: Record<string, string> = {};
  for (let i = 0; i < count; i++) {
    const c = cell(`C-${from + i}`);
    files[`proposals/w${i}/PROPOSAL.md`] = "# t\n\nFinal: yes\n";
    files[`proposals/w${i}/${c.id}.yaml`] = c.yaml;
  }
  return files;
}

async function refused(args: { title?: string; cells?: { id: string; yaml: string }[] }, match: RegExp, o: FakeOptions = {}) {
  const f = fake(o);
  const reply = await proposePlan(f.api, "o/r", opts, { title: args.title ?? "Plan", cells: args.cells ?? [cell("C-002")] });
  assert.match(reply, /^REJECTED/);
  assert.match(reply, match);
  assert.equal(f.commits.length, 0);
  assert.equal(f.moved.length, 0);
}

test("success writes one commit under proposals/ and never cells/", async () => {
  const f = fake();
  const second = cell("C-003", "after: [C-002]");
  const reply = await proposePlan(f.api, "o/r", opts, { title: "My plan", cells: [second, cell("C-002")] });
  assert.equal(reply, "OK proposed chat-c-002: C-002, C-003. The owner publishes or rejects it in the panel.");
  assert.equal(f.commits.length, 1);
  assert.deepEqual(f.moved, ["main:new1"]);
  const paths = f.commits[0].map((e) => e.path).sort();
  assert.deepEqual(paths, ["proposals/chat-c-002/C-002.yaml", "proposals/chat-c-002/C-003.yaml", "proposals/chat-c-002/PROPOSAL.md"]);
  assert.ok(paths.every((p) => !p.startsWith("cells/")));
  const md = f.commits[0].find((e) => e.path.endsWith("PROPOSAL.md"))?.content ?? "";
  assert.ok(md.startsWith("# My plan\n"));
  assert.match(md, /^Final: yes$/m);
  assert.match(md, /\| C-003 \| Cell 003 \| C-002 \| src\/f003\.ts \|/);
});

test("a fake without proposalsTree counts as no proposals", async () => {
  const f = fake({ proposals: null });
  const reply = await proposePlan(f.api, "o/r", opts, { title: "Plan", cells: [cell("C-002")] });
  assert.match(reply, /^OK proposed chat-c-002/);
});

test("refuses an empty, multi-line or too long title", async () => {
  await refused({ title: "  " }, /empty/);
  await refused({ title: "a\nb" }, /single line/);
  await refused({ title: "x".repeat(121) }, /longer than 120/);
});

test("refuses an invalid plan with at most 8 errors", async () => {
  await refused({ cells: [] }, /no cells/);
  await refused({ cells: [{ id: "../x", yaml: "" }] }, /bad cell id/);
  await refused({ cells: [cell("C-002"), cell("C-002")] }, /duplicate/);
  await refused({ cells: [cell("C-001")] }, /already exists/);
  const f = fake();
  const bad = [2, 3, 4].map((n) => ({ id: `C-00${n}`, yaml: `id: C-00${n}\n` }));
  const reply = await proposePlan(f.api, "o/r", opts, { title: "Plan", cells: bad });
  assert.match(reply, /^REJECTED.*invalid plan/);
  assert.equal(reply.split("\n").length, 9);
  assert.equal(f.commits.length, 0);
});

test("refuses a cell over 20000 bytes", async () => {
  await refused({ cells: [cell("C-002", `# ${"x".repeat(20_000)}`)] }, /larger than 20000 bytes/);
});

test("refuses an existing wave directory", async () => {
  await refused({}, /already exists/, { proposals: { "proposals/chat-c-002/PROPOSAL.md": "# old\n" } });
});

test("refuses when 5 proposals wait; published ones do not count", async () => {
  await refused({}, /5 proposals are already waiting/, { proposals: waiting(5) });
  const published = { "proposals/done/PROPOSAL.md": "# d\n", "proposals/done/C-001.yaml": cell("C-001").yaml };
  const f = fake({ proposals: { ...waiting(4), ...published } });
  assert.match(await proposePlan(f.api, "o/r", opts, { title: "Plan", cells: [cell("C-002")] }), /^OK /);
});

test("reports a rejected fast-forward", async () => {
  const f = fake({ ff: "not_ff" });
  const reply = await proposePlan(f.api, "o/r", opts, { title: "Plan", cells: [cell("C-002")] });
  assert.match(reply, /^REJECTED.*moved/);
  assert.equal(f.moved.length, 0);
});
