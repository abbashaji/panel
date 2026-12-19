// initBlueprint with extra_files: one install commit holds the kit files plus the extra files.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as engine from "../src/engine.ts";
import { KIT_FILES, KIT_VERSION } from "../src/kit.ts";
import { FakeGitHub } from "./fakegh.ts";

const REPO = "abbashaji/newproj";
const MARKER = ".github/blueprint-kit.version";
const EXTRA = { "intents/I-001.md": "---\nid: I-001\nkind: intent\ntitle: First\n---\nBuild it.\n", "cells/.gitkeep": "" };

function setup() {
  const fake = new FakeGitHub();
  fake.commit("main", { "README.md": "# newproj\n" }, "chore: initial commit");
  const opts: any = { mainBranch: "main", historyPages: 5, now: () => fake.clock, sleep: async (ms: number) => fake.tick(ms), uuid: () => "u-1" };
  return { fake, opts };
}

async function read(fake: FakeGitHub, paths: string[]): Promise<Record<string, string | null>> {
  return (await fake.readFiles(REPO, "main", paths)) as Record<string, string | null>;
}

async function tip(fake: FakeGitHub): Promise<string | undefined> {
  return (await fake.branchTip(REPO, "main"))?.oid;
}

function expectedKit(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [path, content] of Object.entries(KIT_FILES)) {
    out[path] = path === "blueprint.yaml" ? content.replace(/^project: .*$/m, "project: newproj").replace(/^main_branch: .*$/m, "main_branch: main") : content;
  }
  out[MARKER] = KIT_VERSION + "\n";
  return out;
}

test("extra_files land in the same install commit as the kit files, with exact content", async () => {
  const { fake, opts } = setup();
  const before = await tip(fake);
  const res = await engine.initBlueprint(fake, REPO, opts, { extra_files: EXTRA });
  assert.match(res, /^OK installed/);
  const kit = expectedKit();
  const got = await read(fake, [...Object.keys(kit), ...Object.keys(EXTRA)]);
  for (const [p, c] of Object.entries(kit)) assert.equal(got[p], c, p);
  for (const [p, c] of Object.entries(EXTRA)) assert.equal(got[p], c, p);
  assert.match(res, new RegExp(`\\(${Object.keys(kit).length + Object.keys(EXTRA).length} files\\)`));
  assert.notEqual(await tip(fake), before);
  // one commit: the parent of the new tip is the commit that was there before
  const cmp = await fake.compare(REPO, before as string, "main").catch(() => null);
  if (cmp && typeof (cmp as any).ahead === "number") assert.equal((cmp as any).ahead, 1);
});

test("without extra_files the tree is the kit files and the marker only", async () => {
  const { fake, opts } = setup();
  const res = await engine.initBlueprint(fake, REPO, opts);
  assert.match(res, /^OK installed/);
  const kit = expectedKit();
  const got = await read(fake, [...Object.keys(kit), ...Object.keys(EXTRA), "README.md"]);
  for (const [p, c] of Object.entries(kit)) assert.equal(got[p], c, p);
  for (const p of Object.keys(EXTRA)) assert.equal(got[p], null, p);
  assert.equal(got["README.md"], "# newproj\n");
  assert.match(res, new RegExp(`\\(${Object.keys(kit).length} files\\)`));
  // an empty map adds nothing either
  const other = setup();
  const res2 = await engine.initBlueprint(other.fake, REPO, other.opts, { extra_files: {} });
  assert.equal(res2, res);
});

for (const [label, path] of [
  ["absolute", "/intents/I-001.md"],
  ["dot-dot", "intents/../I-001.md"],
  ["under .github", ".github/workflows/x.yml"],
  ["a kit file", "BLUEPRINT.md"],
  ["a kit file in a folder", "cells/_TEMPLATE.yaml"],
] as const) {
  test(`a ${label} extra path is refused and nothing is written`, async () => {
    const { fake, opts } = setup();
    const before = await tip(fake);
    const res = await engine.initBlueprint(fake, REPO, opts, { extra_files: { "intents/I-001.md": "ok\n", [path]: "bad\n" } });
    assert.match(res, /^REFUSED/);
    assert.equal(await tip(fake), before);
    const got = await read(fake, ["blueprint.yaml", MARKER, "intents/I-001.md"]);
    assert.equal(got["blueprint.yaml"], null);
    assert.equal(got[MARKER], null);
    assert.equal(got["intents/I-001.md"], null);
  });
}

test("extra_files together with upgrade:true is refused and nothing is written", async () => {
  const { fake, opts } = setup();
  assert.match(await engine.initBlueprint(fake, REPO, opts), /^OK installed/);
  const before = await tip(fake);
  const res = await engine.initBlueprint(fake, REPO, opts, { upgrade: true, extra_files: { "docs/x.md": "x\n" } });
  assert.match(res, /^REFUSED/);
  assert.equal(await tip(fake), before);
  assert.equal((await read(fake, ["docs/x.md"]))["docs/x.md"], null);
});
