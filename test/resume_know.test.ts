import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import * as engine from "../src/engine.ts";
import { cellSignal } from "../src/signal.ts";
import { recordRead } from "../src/readledger.ts";
import { RULES } from "../src/protocol.ts";
import { LIMIT_WARNING_TEXT } from "../src/ext.ts";
import { FakeGitHub } from "./fakegh.ts";

const here = dirname(fileURLToPath(import.meta.url));
const REPO = "o/r";
beforeEach(() => engine.clearPlanCache());

function seed(): FakeGitHub {
  const fx = new FakeGitHub();
  const files: Record<string, string> = { "blueprint.yaml": readFileSync(join(here, "example/blueprint.yaml"), "utf-8") };
  for (const f of readdirSync(join(here, "example/cells"))) files[`cells/${f}`] = readFileSync(join(here, "example/cells", f), "utf-8");
  fx.commit("main", files, "plan");
  return fx;
}

function memKv() {
  const m = new Map<string, string>();
  return {
    get: async (k: string) => m.get(k) ?? null,
    put: async (k: string, v: string) => void m.set(k, v),
    delete: async (k: string) => void m.delete(k),
  };
}

let n = 0;
const o = (fx: FakeGitHub) => ({ mainBranch: "main", historyPages: 5, now: () => fx.clock, sleep: async (ms: number) => fx.tick(ms), uuid: () => `k${++n}` });

/** Claim C-000, change one file, release (with or without know:), then let a fresh chat resume it. */
async function resumed(kv: ReturnType<typeof memKv>, know: string | undefined, reads: { path: string; bytes: number }[]): Promise<string> {
  const fx = seed();
  assert.match(await engine.nextCell(fx, REPO, o(fx), "claim"), /^CLAIMED C-000/);
  fx.commit("cell/C-000", { "pyproject.toml": "x" }, "WIP: first\n\nnext: step two");
  if (reads.length) await recordRead(kv, REPO, "C-000", reads);
  const tip = fx.refs.get("cell/C-000")!.slice(0, 7);
  const r = await cellSignal(fx, REPO, o(fx), { cell_id: "C-000", base: tip, kind: "release", next: "resume at step 3", know });
  assert.match(r, /^released C-000/);
  fx.tick(20 * 60000);
  return engine.nextCell(fx, REPO, { ...o(fx), claim: { kv } }, "claim");
}

test("RESUME prints know: right under next:", async () => {
  const r = await resumed(memKv(), "src/a.ts:1-40 = parser entry", []);
  assert.match(r, /^RESUME C-000 /);
  assert.match(r, /\nnext: resume at step 3\nknow: src\/a\.ts:1-40 = parser entry\n/);
  assert.doesNotMatch(r, /READ BEFORE/);
});

test("no know: and no ledger give neither line", async () => {
  const r = await resumed(memKv(), undefined, []);
  assert.match(r, /^RESUME C-000 /);
  assert.doesNotMatch(r, /\nknow:/);
  assert.doesNotMatch(r, /READ BEFORE/);
});

test("READ BEFORE appears from 8 KB on and marks changed files", async () => {
  const r = await resumed(memKv(), "src/big.ts:1-90 = fact", [
    { path: "src/big.ts", bytes: 7 * 1024 },
    { path: "pyproject.toml", bytes: 2 * 1024 },
  ]);
  assert.match(r, /\nREAD BEFORE by earlier chats of this cell: src\/big\.ts 7 KB, pyproject\.toml 2 KB \(changed\)/);
  assert.match(r, /files you already changed are marked \(changed\)\. Do not re-read these in full: use know: and read only the ranges your next step needs\./);
  assert.match(r, /\nknow: src\/big\.ts:1-90 = fact\nREAD BEFORE/);
});

test("READ BEFORE stays away under 8 KB", async () => {
  const r = await resumed(memKv(), "a fact", [{ path: "src/big.ts", bytes: 8 * 1024 - 1 }]);
  assert.doesNotMatch(r, /READ BEFORE/);
  assert.match(r, /\nknow: a fact/);
});

test("READ BEFORE lists the largest 8 and counts the rest", async () => {
  const reads = Array.from({ length: 10 }, (_, i) => ({ path: `src/f${i}.ts`, bytes: (i + 1) * 1024 }));
  const r = await resumed(memKv(), undefined, reads);
  const line = r.split("\n").find((l) => l.startsWith("READ BEFORE"))!;
  assert.ok(line.startsWith("READ BEFORE by earlier chats of this cell: src/f9.ts 10 KB, src/f8.ts 9 KB"));
  assert.match(line, /, \+2 more;/);
  assert.doesNotMatch(line, /src\/f0\.ts/);
});

test("the rules and the limit warning mention know:", () => {
  assert.match(RULES, /read_files shows an outline for files over 400 lines \(use start\/end; full:true if you must\)\. If you release after reading over 8 KB, add know: \(max 600 chars, path:lines = fact\)\./);
  assert.match(LIMIT_WARNING_TEXT, /If you read over 8 KB in this cell, add know: to the release\.$/);
});
