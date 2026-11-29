// readledger.test.ts: the per-cell read ledger (record, merged ranges, 40 file cap, KV failures ignored, 8 KB footer rule).
import { test } from "node:test";
import assert from "node:assert/strict";
import { biggest, footerFor, ledgerKey, loadLedger, mergeRanges, recordRead, summaryLine, LEDGER_TTL_SECONDS, type Ledger, type LedgerKv } from "../src/readledger.ts";

class MemKv implements LedgerKv {
  data = new Map<string, string>();
  ttl = new Map<string, number | undefined>();
  async get(k: string): Promise<string | null> {
    return this.data.get(k) ?? null;
  }
  async put(k: string, v: string, o?: { expirationTtl?: number }): Promise<void> {
    this.data.set(k, v);
    this.ttl.set(k, o?.expirationTtl);
  }
}

const REPO = "o/r";

test("records path, bytes and range under readlog:<repo>:<cell> with a 7 day TTL", async () => {
  const kv = new MemKv();
  const l = await recordRead(kv, REPO, "C-001", [{ path: "src/a.ts", bytes: 100, start: 1, end: 10 }], 1000);
  assert.ok(l);
  assert.equal(ledgerKey(REPO, "C-001"), "readlog:o/r:C-001");
  assert.equal(LEDGER_TTL_SECONDS, 7 * 86400);
  assert.equal(kv.ttl.get("readlog:o/r:C-001"), 7 * 86400);
  const want: Ledger = { v: 1, bytes: 100, files: { "src/a.ts": { b: 100, r: [[1, 10]], at: 1000 } } };
  assert.deepEqual(await loadLedger(kv, REPO, "C-001"), want);
  assert.equal(await loadLedger(kv, REPO, "C-002"), null);
  assert.doesNotMatch(kv.data.get("readlog:o/r:C-001")!, /content|text/); // never file contents
});

test("ranges are merged across calls; an outline adds bytes but no range", async () => {
  const kv = new MemKv();
  await recordRead(kv, REPO, "C-001", [{ path: "src/a.ts", bytes: 100, start: 1, end: 10 }], 1000);
  await recordRead(kv, REPO, "C-001", [{ path: "src/a.ts", bytes: 50, start: 30, end: 40 }, { path: "src/a.ts", bytes: 70, start: 11, end: 20 }], 2000);
  const l = await recordRead(kv, REPO, "C-001", [{ path: "src/a.ts", bytes: 5, start: 5, end: 8 }, { path: "src/big.ts", bytes: 300 }], 3000);
  assert.deepEqual(l, {
    v: 1,
    bytes: 525,
    files: { "src/a.ts": { b: 225, r: [[1, 20], [30, 40]], at: 3000 }, "src/big.ts": { b: 300, r: [], at: 3000 } },
  });
  assert.deepEqual(await loadLedger(kv, REPO, "C-001"), l);
});

test("mergeRanges sorts and joins overlapping or touching ranges", () => {
  assert.deepEqual(mergeRanges([[11, 20], [1, 10], [30, 40], [35, 50], [60, 60]]), [[1, 20], [30, 50], [60, 60]]);
  assert.deepEqual(mergeRanges([]), []);
});

test("at most 40 files: the smallest are dropped first; the byte total keeps counting", async () => {
  const kv = new MemKv();
  const reads = Array.from({ length: 41 }, (_, i) => ({ path: `f${i}.ts`, bytes: i + 1 }));
  const l = (await recordRead(kv, REPO, "C-001", reads, 1))!;
  assert.equal(Object.keys(l.files).length, 40);
  assert.equal("f0.ts" in l.files, false);
  assert.equal("f40.ts" in l.files, true);
  assert.equal(l.bytes, (41 * 42) / 2);
  const again = (await recordRead(kv, REPO, "C-001", [{ path: "tiny.ts", bytes: 1 }], 2))!;
  assert.equal(Object.keys(again.files).length, 40);
  assert.equal("tiny.ts" in again.files, false); // it is the smallest now
});

test("a KV failure is ignored: no throw, no ledger", async () => {
  const getFails: LedgerKv = { get: async () => { throw new Error("kv down"); }, put: async () => {} };
  assert.equal(await recordRead(getFails, REPO, "C-001", [{ path: "a.ts", bytes: 9000 }]), null);
  assert.equal(await loadLedger(getFails, REPO, "C-001"), null);
  const putFails: LedgerKv = { get: async () => null, put: async () => { throw new Error("quota"); } };
  assert.equal(await recordRead(putFails, REPO, "C-001", [{ path: "a.ts", bytes: 9000 }]), null);
  assert.equal(footerFor(null), "");
});

test("a corrupt or foreign stored value is no ledger; the next record starts fresh", async () => {
  const kv = new MemKv();
  kv.data.set("readlog:o/r:C-001", "{not json");
  assert.equal(await loadLedger(kv, REPO, "C-001"), null);
  kv.data.set("readlog:o/r:C-001", JSON.stringify({ v: 2, bytes: 1, files: {} }));
  assert.equal(await loadLedger(kv, REPO, "C-001"), null);
  const l = await recordRead(kv, REPO, "C-001", [{ path: "a.ts", bytes: 10, start: 1, end: 2 }], 5);
  assert.deepEqual(l, { v: 1, bytes: 10, files: { "a.ts": { b: 10, r: [[1, 2]], at: 5 } } });
});

test("footer rule: nothing below 8 KB, '[read so far in this cell: ...]' from 8 KB on", async () => {
  const kv = new MemKv();
  const below = await recordRead(kv, REPO, "C-001", [{ path: "a.ts", bytes: 8191 }]);
  assert.equal(footerFor(below), "");
  const at = await recordRead(kv, REPO, "C-001", [{ path: "a.ts", bytes: 1 }]);
  assert.equal(footerFor(at), "[read so far in this cell: 1 file, 8 KB]");
});

test("summaryLine and biggest", () => {
  const files: Ledger["files"] = {};
  for (let i = 0; i < 9; i++) files[`f${i}.ts`] = { b: i === 4 ? 10000 : 1000 + i, r: [], at: 0 };
  const l: Ledger = { v: 1, bytes: 34 * 1024, files };
  assert.equal(summaryLine(l), "read so far in this cell: 9 files, 34 KB");
  assert.deepEqual(biggest(l, 2).map((x) => [x.path, x.bytes]), [["f4.ts", 10000], ["f8.ts", 1008]]);
  assert.deepEqual(biggest(l, 0), []);
  assert.equal(biggest(l, 100).length, 9);
});
