// selfheal_main.test.ts: which runs tell cell_help that main is red.
import { test } from "node:test";
import assert from "node:assert/strict";

import { FakeGitHub } from "./fakegh.ts";
import { nextCell } from "../src/claim.ts";
import { cellHelp, type HealOptions } from "../src/selfheal.ts";

const REPO = "o/r";

function engine(gh: FakeGitHub): HealOptions {
  let n = 0;
  return { mainBranch: "main", historyPages: 1, now: () => gh.clock, sleep: async () => {}, uuid: () => `u${++n}` };
}

async function setup(): Promise<{ gh: FakeGitHub; base: string }> {
  const gh = new FakeGitHub();
  const cell = 'id: C-001\ntitle: Cell C-001\ngoal: do it\nallowed_paths:\n  - src/a.ts\noutputs:\n  - src/a.ts\nacceptance:\n  - cmd: "true"\n';
  gh.commit("main", { "blueprint.yaml": "project: demo\nlease_minutes: 60\n", "cells/C-001.yaml": cell }, "plan");
  const text = await nextCell(gh, REPO, { ...engine(gh), claim: { pin: "C-001" } }, "claim");
  const m = /^CLAIMED C-001 base=([0-9a-f]+)/.exec(text);
  assert.ok(m, text);
  return { gh, base: m[1] };
}

async function isRed(gh: FakeGitHub, base: string): Promise<boolean> {
  const r = await cellHelp(gh, REPO, engine(gh), { cell_id: "C-001", base, problem: "all tests fail even the ones I did not touch" });
  assert.match(r, /^SELF-HEAL BRIEFING C-001/);
  return /main CI is red/.test(r);
}

function health(gh: FakeGitHub, conclusion: string, ageMin: number): void {
  gh.addRun("main-health.yml", "main-health", "completed", conclusion, ageMin);
}

function staging(gh: FakeGitHub, build: string, deploy: string, ageMin: number): void {
  const run = build === "success" && deploy === "success" ? "success" : build === "skipped" ? "skipped" : "failure";
  const r = gh.addRun("deploy-staging.yml", "staging abc", "completed", run, ageMin);
  gh.jobLists.set(r.id, [{ name: "build", conclusion: build }, { name: "deploy", conclusion: deploy }]);
}

test("red main-health is a red main; a green one is not", async () => {
  const a = await setup();
  health(a.gh, "failure", 5);
  assert.equal(await isRed(a.gh, a.base), true);
  const b = await setup();
  health(b.gh, "success", 5);
  assert.equal(await isRed(b.gh, b.base), false);
});

test("a red build job after a merge overrides an older green health run", async () => {
  const { gh, base } = await setup();
  health(gh, "success", 30);
  staging(gh, "failure", "skipped", 5);
  assert.equal(await isRed(gh, base), true);
});

test("a failed deploy job with a green build is not red", async () => {
  const { gh, base } = await setup();
  staging(gh, "success", "failure", 5);
  assert.equal(await isRed(gh, base), false);
});

test("a newer green overrides an older red", async () => {
  const a = await setup();
  health(a.gh, "failure", 30);
  staging(a.gh, "success", "success", 5);
  assert.equal(await isRed(a.gh, a.base), false);
  const b = await setup();
  staging(b.gh, "failure", "skipped", 30);
  health(b.gh, "success", 5);
  assert.equal(await isRed(b.gh, b.base), false);
});

test("cancelled and skipped are ignored", async () => {
  const { gh, base } = await setup();
  health(gh, "failure", 30);
  health(gh, "cancelled", 10);
  staging(gh, "skipped", "skipped", 5);
  assert.equal(await isRed(gh, base), true);
});

test("an old cell-gate failure on main is ignored", async () => {
  const { gh, base } = await setup();
  gh.addRun("cell-gate.yml", "gate main", "completed", "failure", 5);
  assert.equal(await isRed(gh, base), false);
});

test("an API error means no claim about main", async () => {
  const { gh, base } = await setup();
  staging(gh, "failure", "skipped", 5);
  gh.failNext.runJobs = new Error("boom");
  assert.equal(await isRed(gh, base), false);
});
