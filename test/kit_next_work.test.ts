// kit_next_work.test.ts (C-164): the kit installs the next_work protocol and the context settings.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

import * as engine from "../src/engine.ts";
import type { EngineOptions } from "../src/engine.ts";
import { CONSTANT_PROMPT, NO_CLAIM_TEXT } from "../src/prompt.ts";
import { KIT_VERSION, kitFiles } from "../src/kit.ts";
import { FakeGitHub } from "./fakegh.ts";

const REPO = "o/r";
const MARKER = ".github/blueprint-kit.version";
const OLD_VERSION = "7e2b9a40";
const NL = String.fromCharCode(10);

beforeEach(() => engine.clearPlanCache());

function opts(fx: FakeGitHub): EngineOptions {
  let n = 0;
  return { mainBranch: "main", historyPages: 5, now: () => fx.clock, sleep: async (ms) => fx.tick(ms), uuid: () => `u${++n}` };
}

test("BLUEPRINT.md names next_work, the constant prompt and the PROJECT block", () => {
  const md = kitFiles()["BLUEPRINT.md"];
  assert.match(md, /`next_work`/);
  assert.ok(md.includes(CONSTANT_PROMPT), "the constant prompt is quoted");
  assert.ok(md.includes(NO_CLAIM_TEXT), "the NO_CLAIM answer is explained");
  assert.match(md, /PROJECT/);
  assert.match(md, /a line `repo : owner\/name`/, "a repository named in the owner's prompt is passed as repo");
  assert.match(md, /`next_cell`/, "next_cell stays documented as an alias");
  assert.ok(md.indexOf("next_work") < md.indexOf("next_cell"), "next_work comes first");
  assert.doesNotMatch(md, /§/, "no unrendered marker is left");
});

test("blueprint.yaml documents context and context_budget_kb", () => {
  const yaml = kitFiles()["blueprint.yaml"];
  assert.match(yaml, /^# context:/m);
  assert.match(yaml, /^# context_budget_kb:/m);
});

test("fresh install writes the protocol and the new version marker", async () => {
  const fx = new FakeGitHub();
  fx.commit("main", { "README.md": "hello" + NL }, "init");
  assert.match(await engine.initBlueprint(fx, REPO, opts(fx)), /^OK installed blueprint kit /);
  const got = await fx.readFiles(REPO, "main", ["BLUEPRINT.md", "blueprint.yaml", MARKER]);
  assert.equal(got["BLUEPRINT.md"], kitFiles()["BLUEPRINT.md"]);
  assert.match(got["blueprint.yaml"] ?? "", /context_budget_kb/);
  assert.equal(got[MARKER], KIT_VERSION + NL);
  assert.notEqual(KIT_VERSION, OLD_VERSION);
});

test("an update installs the new protocol and keeps the project's own context settings", async () => {
  const own = ["project: mine", "lease_minutes: 30", "context:", "  - docs/charter.md", "context_budget_kb: 5"].join(NL) + NL;
  const fx = new FakeGitHub();
  fx.commit("main", { "blueprint.yaml": own, "BLUEPRINT.md": "# old protocol" + NL, [MARKER]: OLD_VERSION + NL }, "old kit");
  const o = opts(fx);
  assert.match(await engine.initBlueprint(fx, REPO, o), /^ALREADY_INITIALIZED: installed kit is 7e2b9a40/);
  assert.match(await engine.initBlueprint(fx, REPO, o, { upgrade: true }), /^OK upgraded blueprint kit /);
  const got = await fx.readFiles(REPO, "main", ["BLUEPRINT.md", "blueprint.yaml", MARKER]);
  assert.equal(got["BLUEPRINT.md"], kitFiles()["BLUEPRINT.md"]);
  assert.equal(got[MARKER], KIT_VERSION + NL);
  assert.equal(got["blueprint.yaml"], own, "context settings of the project are not overwritten");
});
