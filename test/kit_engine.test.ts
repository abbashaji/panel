// The kit that init_blueprint installs: TypeScript engine from a git tag, no Python tool.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import * as engine from "../src/engine.ts";
import type { EngineOptions } from "../src/engine.ts";
import { KIT_ENGINE_REPO, KIT_ENGINE_TAG, KIT_FILES, KIT_VERSION, kitFiles } from "../src/kit.ts";
import { FakeGitHub } from "./fakegh.ts";

const here = dirname(fileURLToPath(import.meta.url));
const REPO = "o/r";
const WORKFLOWS = [
  ".github/workflows/cell-checks.yml",
  ".github/workflows/cell-gate.yml",
  ".github/workflows/cell-preflight.yml",
  ".github/workflows/validate-plan.yml",
];
const MARKER = ".github/blueprint-kit.version";
const PYTHON_KIT_VERSION = "16da672e";

beforeEach(() => engine.clearPlanCache());

function opts(fx: FakeGitHub): EngineOptions {
  let n = 0;
  return { mainBranch: "main", historyPages: 5, now: () => fx.clock, sleep: async (ms) => fx.tick(ms), uuid: () => `u${++n}` };
}

function exampleFiles(): Record<string, string> {
  const files: Record<string, string> = { "blueprint.yaml": readFileSync(join(here, "example/blueprint.yaml"), "utf-8") };
  for (const f of readdirSync(join(here, "example/cells"))) files[`cells/${f}`] = readFileSync(join(here, "example/cells", f), "utf-8");
  return files;
}

/** What a repository that got the old Python kit looks like: Python workflows, Python tools, the old version marker. */
function pythonInstall(): Record<string, string> {
  const files: Record<string, string> = { ...exampleFiles(), [MARKER]: PYTHON_KIT_VERSION + "\n" };
  for (const w of WORKFLOWS) files[w] = `# old python workflow\n- run: python trusted/tools/cell_gate.py --mode check\n- run: python tools/validate_graph.py --waves\n`;
  for (const t of ["cell_gate.py", "blueprintlib.py", "next_cell.py", "validate_graph.py"]) files[`tools/${t}`] = `# old python tool ${t}\n`;
  return files;
}

const NOT_PYTHON = /cell_gate\.py|validate_graph\.py|next_cell\.py|blueprintlib|tools\/|setup-python|pip install pyyaml/;

test("kit parameters default to abbashaji/panel and the tag gate", () => {
  assert.equal(KIT_ENGINE_REPO, "abbashaji/panel");
  assert.equal(KIT_ENGINE_TAG, "gate");
  assert.deepEqual(kitFiles(), kitFiles({ engineRepo: "abbashaji/panel", engineTag: "gate" }));
  assert.deepEqual(KIT_FILES, kitFiles());
  assert.notEqual(KIT_VERSION, PYTHON_KIT_VERSION);
});

test("the kit has no Python tool and its workflows run the engine from the tag", () => {
  const files = kitFiles();
  assert.deepEqual(Object.keys(files).filter((p) => p.endsWith(".py") || p.startsWith("tools/")), []);
  for (const w of WORKFLOWS) assert.ok(files[w], `${w} is part of the kit`);
  for (const w of WORKFLOWS) assert.doesNotMatch(files[w], NOT_PYTHON, `${w} calls no Python tool`);
  const checks = files[".github/workflows/cell-checks.yml"];
  for (const mode of ["check", "run-one", "aggregate"]) assert.match(checks, new RegExp(`node gate/engine/gate\\.ts --mode ${mode}\\b`));
  assert.match(files[".github/workflows/validate-plan.yml"], /node gate\/engine\/validate_graph\.ts --root \. --waves/);
  assert.doesNotMatch(Object.values(files).join("\n"), /@@|@\{\{/, "no unrendered placeholder is left");
});

test("every job that runs the engine checks it out from the tag and reads plan and config from the default branch", () => {
  const checks = kitFiles()[".github/workflows/cell-checks.yml"];
  const pins = checks.match(/repository: abbashaji\/panel\n\s+ref: refs\/tags\/gate\n\s+path: gate\n/g) ?? [];
  assert.equal(pins.length, 3, "plan, accept and verdict each check out the engine");
  const trusted = checks.match(/ref: \$\{\{ github\.event\.repository\.default_branch \}\}\n\s+path: trusted\n/g) ?? [];
  assert.equal(trusted.length, 3, "plan, accept and verdict each read the plan from the default branch");
  assert.match(checks, /--trusted trusted --work work/);
  assert.match(checks, /npm ci --omit=dev --ignore-scripts/);
  const validate = kitFiles()[".github/workflows/validate-plan.yml"];
  assert.match(validate, /repository: abbashaji\/panel\n\s+ref: refs\/tags\/gate\n\s+path: gate\n/);
});

test("parameters replace the repository and the tag everywhere and nothing else changes", () => {
  const custom = kitFiles({ engineRepo: "acme/engine", engineTag: "gate-2" });
  const wf = [custom[".github/workflows/cell-checks.yml"], custom[".github/workflows/validate-plan.yml"]].join("\n");
  assert.match(wf, /repository: acme\/engine\n\s+ref: refs\/tags\/gate-2\n/);
  assert.doesNotMatch(wf, /abbashaji\/panel|refs\/tags\/gate\n/);
  const dflt = kitFiles();
  for (const p of Object.keys(dflt)) {
    if (p === ".github/workflows/cell-checks.yml" || p === ".github/workflows/validate-plan.yml") assert.notEqual(custom[p], dflt[p], p);
    else assert.equal(custom[p], dflt[p], p);
  }
  assert.deepEqual(kitFiles({ engineTag: "gate-2" })[".github/workflows/validate-plan.yml"], custom[".github/workflows/validate-plan.yml"].replaceAll("acme/engine", "abbashaji/panel"));
  assert.throws(() => kitFiles({ engineRepo: "no-slash" }), /invalid engineRepo/);
  assert.throws(() => kitFiles({ engineRepo: "a/b\nrun: evil" }), /invalid engineRepo/);
  assert.throws(() => kitFiles({ engineTag: "gate 2" }), /invalid engineTag/);
  assert.throws(() => kitFiles({ engineTag: "x\nrun: evil" }), /invalid engineTag/);
});

test("fresh install writes the TypeScript workflows, the config and no Python file", async () => {
  const fx = new FakeGitHub();
  fx.commit("main", { "README.md": "hello\n" }, "init");
  const res = await engine.initBlueprint(fx, REPO, opts(fx));
  assert.match(res, /^OK installed blueprint kit /);
  const paths = [...WORKFLOWS, "BLUEPRINT.md", "blueprint.yaml", "cells/_TEMPLATE.yaml", "docs/decisions.md", MARKER];
  const got = await fx.readFiles(REPO, "main", [...paths, "tools/cell_gate.py", "tools/blueprintlib.py"]);
  for (const w of WORKFLOWS) {
    assert.equal(got[w], kitFiles()[w], w);
    assert.doesNotMatch(got[w] ?? "", NOT_PYTHON, w);
  }
  assert.equal(got[MARKER], KIT_VERSION + "\n");
  assert.equal(got["tools/cell_gate.py"], null);
  assert.equal(got["tools/blueprintlib.py"], null);
});

test("upgrade of a Python install writes the new workflows, writes no tools/*.py and leaves no workflow that calls Python tools", async () => {
  const fx = new FakeGitHub();
  fx.commit("main", pythonInstall(), "python kit");
  const o = opts(fx);
  assert.match(await engine.initBlueprint(fx, REPO, o), /^ALREADY_INITIALIZED: installed kit is 16da672e/);
  const res = await engine.initBlueprint(fx, REPO, o, { upgrade: true });
  assert.match(res, /^OK upgraded blueprint kit /);
  const tools = ["tools/cell_gate.py", "tools/blueprintlib.py", "tools/next_cell.py", "tools/validate_graph.py"];
  const got = await fx.readFiles(REPO, "main", [...WORKFLOWS, MARKER, ...tools]);
  for (const w of WORKFLOWS) {
    assert.equal(got[w], kitFiles()[w], w);
    assert.doesNotMatch(got[w] ?? "", NOT_PYTHON, w);
  }
  assert.equal(got[MARKER], KIT_VERSION + "\n");
  // Old tools are not part of the kit: the upgrade neither rewrites nor restores them.
  for (const t of tools) assert.equal(got[t], `# old python tool ${t.slice(6)}\n`, t);
  assert.match(await engine.initBlueprint(fx, REPO, o), /^ALREADY_INITIALIZED: kit .* is current/);
});
