// hotfiles.test.ts: thresholds, top 5, KV failure gives [], contents are never read.
import { test } from "node:test";
import assert from "node:assert/strict";

import { hotFiles, type HotKv } from "../src/hotfiles.ts";

const REPO = "o/r";
const KB = 1024;

type Files = Record<string, number>;

function fakeKv(cells: Record<string, Files>, extraKeys: Record<string, string> = {}) {
  const store = new Map<string, string>();
  for (const [cell, files] of Object.entries(cells)) {
    const out: Record<string, { b: number; r: [number, number][]; at: number }> = {};
    let bytes = 0;
    for (const [p, b] of Object.entries(files)) {
      out[p] = { b, r: [], at: 1 };
      bytes += b;
    }
    store.set(`readlog:${REPO}:${cell}`, JSON.stringify({ v: 1, bytes, files: out }));
  }
  for (const [k, v] of Object.entries(extraKeys)) store.set(k, v);
  const gets: string[] = [];
  const lists: { prefix?: string; limit?: number }[] = [];
  const kv: HotKv = {
    async get(k) {
      gets.push(k);
      return store.get(k) ?? null;
    },
    async put() {
      throw new Error("hotFiles must never write");
    },
    async list(o) {
      lists.push(o);
      return { keys: [...store.keys()].filter((k) => k.startsWith(o.prefix ?? "")).map((name) => ({ name })) };
    },
  };
  return { kv, gets, lists };
}

test("hotFiles: 3 cells and 6 KB give a line, with the exact wording", async () => {
  const { kv } = fakeKv({ "C-001": { "src/a.ts": 2 * KB }, "C-002": { "src/a.ts": 2 * KB }, "C-003": { "src/a.ts": 2 * KB } });
  assert.deepEqual(await hotFiles(kv, REPO), [
    "TOKEN HOTSPOT: src/a.ts was read in 3 cells, about 6 KB in total. A short digest doc (for example docs/digest/<name>.md, 40 lines) that those cells read instead would save most of it.",
  ]);
});

test("hotFiles: below 3 cells or below 6 KB gives nothing", async () => {
  const two = fakeKv({ "C-001": { "src/a.ts": 20 * KB }, "C-002": { "src/a.ts": 20 * KB } });
  assert.deepEqual(await hotFiles(two.kv, REPO), []);
  const small = fakeKv({ "C-001": { "src/a.ts": 2 * KB }, "C-002": { "src/a.ts": 2 * KB }, "C-003": { "src/a.ts": 2 * KB - 1 } });
  assert.deepEqual(await hotFiles(small.kv, REPO), []);
});

test("hotFiles: the same cell counts once per path; other repos are ignored", async () => {
  const { kv, lists } = fakeKv({ "C-001": { "src/a.ts": 9 * KB } }, { "readlog:x/y:C-009": "{}" });
  assert.deepEqual(await hotFiles(kv, REPO), []);
  assert.equal(lists[0].prefix, `readlog:${REPO}:`);
  assert.equal(lists[0].limit, 100);
});

test("hotFiles: at most 5 lines, biggest total first", async () => {
  const cells: Record<string, Files> = {};
  for (let c = 1; c <= 3; c++) {
    const f: Files = {};
    for (let p = 1; p <= 7; p++) f[`src/f${p}.ts`] = p * 3 * KB;
    cells[`C-00${c}`] = f;
  }
  const out = await hotFiles(fakeKv(cells).kv, REPO);
  assert.equal(out.length, 5);
  assert.match(out[0], /^TOKEN HOTSPOT: src\/f7\.ts was read in 3 cells, about 63 KB/);
  assert.match(out[4], /^TOKEN HOTSPOT: src\/f3\.ts /);
});

test("hotFiles: a KV failure gives []", async () => {
  const bad: HotKv = {
    async get() {
      throw new Error("down");
    },
    async put() {},
    async list() {
      throw new Error("down");
    },
  };
  assert.deepEqual(await hotFiles(bad, REPO), []);
  const badGet: HotKv = {
    async get() {
      throw new Error("down");
    },
    async put() {},
    async list() {
      return { keys: [{ name: `readlog:${REPO}:C-001` }] };
    },
  };
  assert.deepEqual(await hotFiles(badGet, REPO), []);
});

test("hotFiles: only readlog ledgers are read, nothing is written, no contents appear", async () => {
  const { kv, gets } = fakeKv({ "C-001": { "src/a.ts": 4 * KB }, "C-002": { "src/a.ts": 4 * KB }, "C-003": { "src/a.ts": 4 * KB } });
  const out = await hotFiles(kv, REPO);
  assert.equal(out.length, 1);
  assert.ok(gets.length > 0 && gets.every((k) => k.startsWith(`readlog:${REPO}:`)));
});
