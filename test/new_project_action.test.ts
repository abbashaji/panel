import assert from "node:assert/strict";
import { test } from "node:test";
import { buildIntentFile, newProject, validateIdea, type NewProjectDeps } from "../src/new_project.ts";
import { extractOwnerWordsBlock } from "../src/genesis.ts";
import { parseIntent } from "../src/intent.ts";

const REPO = "alice/demo";
const MARKER = ".github/blueprint-kit.version";

interface Commit {
  entries: { path: string; content: string | null }[];
  message: string;
}

function fakeRepo(initial: Record<string, string> = {}, opts: { tamper?: boolean } = {}) {
  const files = new Map(Object.entries(initial));
  const commits: Commit[] = [];
  let pending: Commit | null = null;
  const api: any = {
    async listDir(_r: string, _ref: string, path: string) {
      assert.equal(path, "");
      return [...new Set([...files.keys()].map((p) => (p.includes("/") ? p.split("/")[0] + "/" : p)))];
    },
    async readFiles(_r: string, _ref: string, paths: string[]) {
      const out: Record<string, string | null> = {};
      for (const p of paths) {
        const v = files.get(p) ?? null;
        out[p] = opts.tamper && v !== null ? v + "tampered" : v;
      }
      return out;
    },
    async commitFiles(_r: string, _p: string, _t: string, entries: Commit["entries"], message: string) {
      pending = { entries, message };
      commits.push(pending);
      return `oid${commits.length}`;
    },
    async fastForward() {
      for (const e of pending!.entries) if (e.content !== null) files.set(e.path, e.content);
      return "ok";
    },
  };
  // Stands in for initBlueprint: one install commit with a kit file, the extra files and the marker.
  const initCalls: { extra_files?: Record<string, string> }[] = [];
  const init: NonNullable<NewProjectDeps["init"]> = async (a, repo, _opts, args = {}) => {
    initCalls.push(args);
    const entries = [
      { path: "blueprint.yaml", content: "project: demo\nmain_branch: main\n" },
      ...Object.entries(args.extra_files ?? {}).map(([path, content]) => ({ path, content })),
      { path: MARKER, content: "1\n" },
    ];
    const oid = await a.commitFiles(repo, "p", "t", entries, "chore: install blueprint kit");
    await a.fastForward(repo, "main", oid);
    return "OK installed blueprint kit";
  };
  const deps: NewProjectDeps = { opts: { mainBranch: "main" } as any, init };
  return { api, files, commits, initCalls, deps };
}

test("validateIdea: 4096 bytes passes, 4097 fails, bytes are UTF-8", () => {
  assert.equal(validateIdea("a".repeat(4096)).ok, true);
  const over = validateIdea("a".repeat(4097));
  assert.equal(over.ok, false);
  if (!over.ok) assert.match(over.message, /4097/);
  assert.equal(validateIdea("é".repeat(2048)).ok, true);
  assert.equal(validateIdea("é".repeat(2049)).ok, false);
});

test("validateIdea: empty is refused; line endings change, nothing else does", () => {
  assert.equal(validateIdea("").ok, false);
  assert.equal(validateIdea(" \n\t ").ok, false);
  const r = validateIdea("  one\r\ntwo\rthree  \n");
  assert.deepEqual(r, { ok: true, text: "  one\ntwo\nthree  \n" });
});

test("buildIntentFile: idea verbatim under the heading, never in front matter", () => {
  const idea = "A tool for tea.\n\nIt has --- dashes and <b>tags</b>.";
  const file = buildIntentFile(idea);
  assert.ok(file.startsWith("---\nid: I-001\nkind: intent\n"));
  const frontEnd = file.indexOf("\n---\n", 4);
  assert.ok(!file.slice(0, frontEnd).includes("tea"));
  assert.equal(extractOwnerWordsBlock(file), "## Owner's words\n\n" + idea);
  assert.ok(file.includes(idea));
  const parsed = parseIntent("intents/I-001.md", file);
  assert.equal(parsed.ok, true);
});

test("newProject: one install commit holds the kit, the intent and cells/.gitkeep", async () => {
  const t = fakeRepo({ "README.md": "# demo\n" });
  const r = await newProject(t.api, { repo: REPO, idea: "Make a tea tracker.\r\n" }, t.deps);
  assert.equal(r.answer, "OK");
  assert.equal(r.itemId, "I-001");
  assert.equal(t.commits.length, 1);
  assert.deepEqual(Object.keys(t.initCalls[0].extra_files!).sort(), ["cells/.gitkeep", "intents/I-001.md"]);
  const paths = t.commits[0].entries.map((e) => e.path);
  for (const p of ["blueprint.yaml", "intents/I-001.md", "cells/.gitkeep", MARKER]) assert.ok(paths.includes(p), p);
  assert.equal(t.files.get("intents/I-001.md"), buildIntentFile("Make a tea tracker.\n"));
  assert.equal(t.files.get("cells/.gitkeep"), "");
});

test("newProject: an empty repository is accepted", async () => {
  const t = fakeRepo();
  const r = await newProject(t.api, { repo: REPO, idea: "x" }, t.deps);
  assert.equal(r.answer, "OK");
  assert.equal(t.commits.length, 1);
});

test("newProject: a repository with the kit marker is refused and nothing is written", async () => {
  const t = fakeRepo({ "README.md": "# demo\n", [MARKER]: "1\n" });
  const r = await newProject(t.api, { repo: REPO, idea: "x" }, t.deps);
  assert.equal(r.answer, "ALREADY_INITIALIZED");
  assert.match(r.message, /by hand/);
  assert.equal(t.initCalls.length, 0);
  assert.equal(t.commits.length, 0);
});

test("newProject: a repository with more than a README is refused and nothing is written", async () => {
  const t = fakeRepo({ "README.md": "# demo\n", "src/a.ts": "x" });
  const r = await newProject(t.api, { repo: REPO, idea: "x" }, t.deps);
  assert.equal(r.answer, "REFUSED");
  assert.equal(t.initCalls.length, 0);
  assert.equal(t.commits.length, 0);
});

test("newProject: an invalid idea writes nothing", async () => {
  const t = fakeRepo();
  const r = await newProject(t.api, { repo: REPO, idea: "a".repeat(4097) }, t.deps);
  assert.equal(r.answer, "INVALID");
  assert.equal(t.commits.length, 0);
});

test("newProject: a read-back that differs from what was sent fails", async () => {
  const t = fakeRepo({ "README.md": "# demo\n" }, { tamper: true });
  const r = await newProject(t.api, { repo: REPO, idea: "Make a tea tracker." }, t.deps);
  assert.equal(r.answer, "FAILED");
  assert.equal(r.itemId, undefined);
});
