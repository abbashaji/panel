import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { ApiError } from "../src/api.ts";
import { FakeGitHub } from "./fakegh.ts";
import { clearPlanCache } from "../src/common.ts";
import { buildPanelState, clearPanelCache } from "../src/panel/state.ts";

const env = { OAUTH_KV: { get: async () => null }, GITHUB_TOKEN: "t" } as any;

beforeEach(() => {
  clearPanelCache();
  clearPlanCache();
});

function cellYaml(id: string, after: string[] = []): string {
  return [
    `id: ${id}`, `title: Cell ${id}`, "type: normal", "priority: 0", "goal: |", `  do ${id}`,
    `after: [${after.join(", ")}]`, "provides: []", "read: []", "allowed_paths:", `  - src/${id}.ts`,
    "outputs:", `  - src/${id}.ts`, "acceptance:", "  - cmd: npm test", "notes: ok", "",
  ].join("\n");
}

function proposalMd(title: string, final: boolean, ids: string[]): string {
  const rows = ids.map((id) => `| ${id} | Cell ${id} | - | src/${id}.ts |`);
  return [`# ${title}`, "", `Final: ${final ? "yes" : "no"}`, "", "| id | title | depends on | outputs |", "| --- | --- | --- | --- |", ...rows, ""].join("\n");
}

/** main with mainCells in cells/ and one proposal wave per entry of waves (wave -> cell ids; each cell depends on the one before it). */
function seeded(mainCells: string[], waves: Record<string, string[]>) {
  const gh = new FakeGitHub();
  const files: Record<string, string> = { "blueprint.yaml": "project: demo\nmain_branch: main\n" };
  for (const id of mainCells) files[`cells/${id}.yaml`] = cellYaml(id);
  for (const [wave, ids] of Object.entries(waves)) {
    files[`proposals/${wave}/PROPOSAL.md`] = proposalMd(`Wave ${wave}`, false, ids);
    ids.forEach((id, i) => {
      files[`proposals/${wave}/${id}.yaml`] = cellYaml(id, i ? [ids[i - 1]] : []);
    });
  }
  gh.commit("main", files, "seed");
  return { gh, o: { mainBranch: "main", historyPages: 0, now: () => gh.clock, sleep: async () => {}, uuid: () => "u" } };
}

const build = (s: ReturnType<typeof seeded>) => buildPanelState(env, "o/r", { api: s.gh, opts: s.o });

test("no proposals: the field is absent and proposalsTree is called once", async () => {
  const s = seeded(["C-000"], {});
  const st = await build(s);
  assert.equal("proposals" in st, false);
  assert.equal(st.cells.length, 1);
  assert.equal(s.gh.callCount("proposalsTree"), 1);
});

test("one proposed wave: title, final, status, tree_sha and cell summaries", async () => {
  const s = seeded(["C-000"], { "wave-b": ["C-001", "C-002"] });
  const st = await build(s);
  assert.equal(st.proposals!.length, 1);
  const p = st.proposals![0];
  assert.equal(p.wave, "wave-b");
  assert.equal(p.title, "Wave wave-b");
  assert.equal(p.final, false);
  assert.equal(p.status, "proposed");
  assert.match(p.tree_sha, /^[0-9a-f]{40}$/);
  assert.equal(p.tree_sha, (await s.gh.proposalsTree("o/r", "main"))!.waveShas["wave-b"]);
  assert.deepEqual(p.cells, [
    { id: "C-001", title: "Cell C-001", after: [], outputs: ["src/C-001.ts"], allowed_paths: ["src/C-001.ts"], commands: ["npm test"] },
    { id: "C-002", title: "Cell C-002", after: ["C-001"], outputs: ["src/C-002.ts"], allowed_paths: ["src/C-002.ts"], commands: ["npm test"] },
  ]);
});

test("one published wave: every cell id exists in cells/ on main", async () => {
  const st = await build(seeded(["C-001", "C-002"], { "wave-b": ["C-001", "C-002"] }));
  assert.equal(st.proposals![0].status, "published");
});

test("one partial wave: only some cell ids exist in cells/ on main", async () => {
  const st = await build(seeded(["C-001"], { "wave-b": ["C-001", "C-002"] }));
  assert.equal(st.proposals![0].status, "partial");
});

test("waves are sorted and tree_sha follows the content of its own wave only", async () => {
  const s = seeded(["C-000"], { "wave-b": ["C-001"], "wave-a": ["C-002"] });
  const first = await build(s);
  assert.deepEqual(first.proposals!.map((p) => p.wave), ["wave-a", "wave-b"]);
  s.gh.commit("main", { "proposals/wave-b/PROPOSAL.md": proposalMd("Renamed", true, ["C-001"]) }, "edit wave-b");
  const second = await build(s);
  const [a1, b1] = first.proposals!;
  const [a2, b2] = second.proposals!;
  assert.equal(a2.tree_sha, a1.tree_sha);
  assert.notEqual(b2.tree_sha, b1.tree_sha);
  assert.equal(b2.title, "Renamed");
  assert.equal(b2.final, true);
});

test("a failing proposalsTree call leaves the state without proposals and never breaks it", async () => {
  const s = seeded(["C-000"], { "wave-b": ["C-001"] });
  s.gh.failNext.proposalsTree = new ApiError("boom", 502);
  const st = await build(s);
  assert.equal("proposals" in st, false);
  assert.equal(st.cells.length, 1);
  assert.equal(s.gh.callCount("proposalsTree"), 1);
  s.gh.commit("main", { "docs/x.md": "x" }, "main moved");
  const again = await build(s);
  assert.equal(again.proposals!.length, 1);
});

test("an api without proposalsTree leaves the state without proposals", async () => {
  const s = seeded(["C-000"], { "wave-b": ["C-001"] });
  (s.gh as any).proposalsTree = undefined;
  const st = await build(s);
  assert.equal("proposals" in st, false);
  assert.equal(st.cells.length, 1);
});

test("at most one proposalsTree call per build, none for cached builds", async () => {
  const s = seeded(["C-000"], { "wave-a": ["C-001"], "wave-b": ["C-002"], "wave-c": ["C-003"] });
  await build(s);
  assert.equal(s.gh.callCount("proposalsTree"), 1);
  for (let i = 0; i < 5; i++) {
    s.gh.tick(1000);
    await build(s);
  }
  assert.equal(s.gh.callCount("proposalsTree"), 1);
  s.gh.commit("main", { "docs/x.md": "x" }, "main moved");
  await build(s);
  assert.equal(s.gh.callCount("proposalsTree"), 2);
});
