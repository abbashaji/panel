import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, test } from "node:test";

const SCRIPT = resolve("engine/validate_proposal.ts");
const made: string[] = [];

after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});

function cellYaml(id: string, title: string, opts: { path?: string; acceptance?: boolean } = {}): string {
  const p = opts.path ?? `src/${id}.ts`;
  const acc = opts.acceptance === false ? "" : "acceptance:\n  - cmd: node --version\n";
  return `id: ${id}\ntitle: ${title}\ngoal: test cell\nafter: []\nread: []\nallowed_paths:\n  - ${p}\noutputs:\n  - ${p}\n${acc}`;
}

function md(final: boolean, ids: string[]): string {
  const rows = ids.map((id) => `| ${id} | t | - | src/${id}.ts |`).join("\n");
  return `# Wave X\n\nFinal: ${final ? "yes" : "no"}\n\n| id | title | depends on | outputs |\n|---|---|---|---|\n${rows}\n`;
}

/** A temporary root with one existing cell C-001 and proposals/wave-x holding the given files. */
function makeRoot(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "vp-"));
  made.push(root);
  mkdirSync(join(root, "cells"));
  writeFileSync(join(root, "cells", "C-001.yaml"), cellYaml("C-001", "Existing"));
  mkdirSync(join(root, "proposals", "wave-x"), { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, "proposals", "wave-x", name), text);
  return root;
}

function run(args: string[], cwd?: string) {
  const r = spawnSync("node", [SCRIPT, ...args], { encoding: "utf8", cwd });
  return { code: r.status, out: r.stdout ?? "", err: r.stderr ?? "" };
}

test("a valid proposal prints OK", () => {
  const root = makeRoot({ "PROPOSAL.md": md(true, ["C-002"]), "C-002.yaml": cellYaml("C-002", "Do it") });
  const r = run(["proposals/wave-x", "--root", root]);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /^OK: wave-x, 1 cell\(s\), \d+ warning\(s\)$/m);
});

test("a file not named after its cell id is invalid", () => {
  const root = makeRoot({ "PROPOSAL.md": md(true, ["C-002"]), "C-003.yaml": cellYaml("C-002", "Do it") });
  const r = run(["proposals/wave-x", "--root", root]);
  assert.equal(r.code, 1);
  assert.match(r.out, /ERROR .*named after its own id/);
  assert.match(r.out, /INVALID: \d+ error\(s\)/);
});

test("an id that is not greater than the existing ids is invalid", () => {
  const root = makeRoot({ "PROPOSAL.md": md(true, ["C-001"]), "C-001.yaml": cellYaml("C-001", "Dup") });
  const r = run(["proposals/wave-x", "--root", root]);
  assert.equal(r.code, 1);
  assert.match(r.out, /ERROR C-001: id already exists/);
});

test("more than 12 cells is invalid", () => {
  const files: Record<string, string> = {};
  const ids: string[] = [];
  for (let i = 2; i < 15; i++) {
    const id = `C-${String(i).padStart(3, "0")}`;
    ids.push(id);
    files[`${id}.yaml`] = cellYaml(id, `Cell ${i}`);
  }
  files["PROPOSAL.md"] = md(true, ids);
  const r = run(["proposals/wave-x", "--root", makeRoot(files)]);
  assert.equal(r.code, 1);
  assert.match(r.out, /ERROR 13 cells exceeds the maximum of 12/);
});

test("a cell without acceptance commands is invalid", () => {
  const root = makeRoot({
    "PROPOSAL.md": md(true, ["C-002"]),
    "C-002.yaml": cellYaml("C-002", "No acceptance", { acceptance: false }),
  });
  const r = run(["proposals/wave-x", "--root", root]);
  assert.equal(r.code, 1);
  assert.match(r.out, /ERROR /);
});

test("a protected path in allowed_paths is invalid", () => {
  const root = makeRoot({
    "PROPOSAL.md": md(true, ["C-002"]),
    "C-002.yaml": cellYaml("C-002", "Protected", { path: ".github/workflows/ci.yml" }),
  });
  const r = run(["proposals/wave-x", "--root", root]);
  assert.equal(r.code, 1);
  assert.match(r.out, /ERROR /);
});

test("a non-final proposal needs a closing 'Plan wave' cell", () => {
  const root = makeRoot({ "PROPOSAL.md": md(false, ["C-002"]), "C-002.yaml": cellYaml("C-002", "Do it") });
  const r = run(["proposals/wave-x", "--root", root]);
  assert.equal(r.code, 1);
  assert.match(r.out, /ERROR C-002: the last cell must have a title starting 'Plan wave'/);
  const ok = makeRoot({ "PROPOSAL.md": md(false, ["C-002"]), "C-002.yaml": cellYaml("C-002", "Plan wave Y") });
  assert.equal(run(["proposals/wave-x", "--root", ok]).code, 0);
});

test("a missing directory exits 2 with a usage line", () => {
  const root = makeRoot({});
  const r = run(["proposals/nope", "--root", root]);
  assert.equal(r.code, 2);
  assert.match(r.err, /usage: validate_proposal\.ts/);
});

test("a tiny valid proposal passes on this repository's own cells/", () => {
  const dir = mkdtempSync(join(tmpdir(), "vp-own-"));
  made.push(dir);
  writeFileSync(join(dir, "PROPOSAL.md"), md(true, ["C-9999"]));
  writeFileSync(join(dir, "C-9999.yaml"), cellYaml("C-9999", "Tiny", { path: "tmp/c9999.txt" }));
  const r = run([dir, "--root", resolve(".")]);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /^OK: .*, 1 cell\(s\), \d+ warning\(s\)$/m);
});
