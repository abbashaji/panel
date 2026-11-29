// readledger.ts
//
// The read ledger of a cell: after each read_files call that has a cell_id, plain code records what the answer actually sent
// (path, bytes, line ranges; never file contents) in KV under readlog:<repo>:<cell>, kept 7 days. The model writes nothing here.
// Advisory only: no function throws, and any KV or JSON error means "no ledger".

export interface LedgerKv {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

/** One file: bytes sent so far (b), merged 1-based inclusive line ranges sent (r), time of the last read in ms (at). */
export interface LedgerFile {
  b: number;
  r: [number, number][];
  at: number;
}

/** bytes: everything read_files sent for the cell (files dropped by the 40 file cap still count). */
export interface Ledger {
  v: 1;
  bytes: number;
  files: Record<string, LedgerFile>;
}

/** What one file in one read_files answer sent. start/end: the line range sent; absent for an outline. */
export interface ReadRecord {
  path: string;
  bytes: number;
  start?: number;
  end?: number;
}

export const LEDGER_TTL_SECONDS = 7 * 24 * 60 * 60;
export const LEDGER_MAX_FILES = 40;
export const FOOTER_MIN_BYTES = 8 * 1024;

export const ledgerKey = (repo: string, cell: string): string => `readlog:${repo}:${cell}`;

const isCount = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0;
const own = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

function isLedger(x: unknown): x is Ledger {
  if (!x || typeof x !== "object") return false;
  const l = x as Ledger;
  if (l.v !== 1 || !isCount(l.bytes) || !l.files || typeof l.files !== "object" || Array.isArray(l.files)) return false;
  return Object.values(l.files).every(
    (f) => !!f && isCount(f.b) && typeof f.at === "number" && Array.isArray(f.r) && f.r.every((p) => Array.isArray(p) && p.length === 2 && Number.isInteger(p[0]) && Number.isInteger(p[1])),
  );
}

function parse(raw: string | null): Ledger | null {
  if (!raw) return null;
  try {
    const x: unknown = JSON.parse(raw);
    return isLedger(x) ? x : null;
  } catch {
    return null;
  }
}

/** Sort and merge overlapping or touching ranges: [[11,20],[1,10],[30,40]] -> [[1,20],[30,40]]. */
export function mergeRanges(ranges: [number, number][]): [number, number][] {
  const sorted = ranges.map(([a, b]): [number, number] => [Math.min(a, b), Math.max(a, b)]).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  const out: [number, number][] = [];
  for (const [a, b] of sorted) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + 1) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/** The ledger of a cell, or null (none yet, unreadable, or any KV error). */
export async function loadLedger(kv: LedgerKv, repo: string, cell: string): Promise<Ledger | null> {
  try {
    return parse(await kv.get(ledgerKey(repo, cell)));
  } catch {
    return null;
  }
}

/** Add what one read_files answer sent; returns the stored ledger, or null on any KV error (nothing is recorded then). */
export async function recordRead(kv: LedgerKv, repo: string, cell: string, reads: ReadRecord[], now: number = Date.now()): Promise<Ledger | null> {
  try {
    const key = ledgerKey(repo, cell);
    const ledger: Ledger = parse(await kv.get(key)) ?? { v: 1, bytes: 0, files: {} };
    for (const rd of reads ?? []) {
      if (!rd || typeof rd.path !== "string" || !rd.path || rd.path === "__proto__" || !isCount(rd.bytes)) continue;
      let f = own(ledger.files, rd.path) ? ledger.files[rd.path] : undefined;
      if (!f) {
        f = { b: 0, r: [], at: now };
        ledger.files[rd.path] = f;
      }
      f.b += rd.bytes;
      f.at = now;
      ledger.bytes += rd.bytes;
      const s = rd.start;
      const e = rd.end;
      if (typeof s === "number" && typeof e === "number" && Number.isInteger(s) && Number.isInteger(e) && s >= 1 && e >= s) f.r = mergeRanges([...f.r, [s, e]]);
    }
    const entries = Object.entries(ledger.files);
    if (entries.length > LEDGER_MAX_FILES) {
      // Smallest first (then oldest, then by path) so the drop order is deterministic.
      entries.sort(([pa, a], [pb, b]) => a.b - b.b || a.at - b.at || (pa < pb ? -1 : pa > pb ? 1 : 0));
      for (const [p] of entries.slice(0, entries.length - LEDGER_MAX_FILES)) delete ledger.files[p];
    }
    await kv.put(key, JSON.stringify(ledger), { expirationTtl: LEDGER_TTL_SECONDS });
    return ledger;
  } catch {
    return null;
  }
}

/** 'read so far in this cell: 9 files, 34 KB' */
export function summaryLine(ledger: Ledger): string {
  const n = Object.keys(ledger.files).length;
  return `read so far in this cell: ${n} ${n === 1 ? "file" : "files"}, ${Math.round(ledger.bytes / 1024)} KB`;
}

/** The read_files footer: '[<summaryLine>]' from 8 KB on, else "" (small reads cost no extra tokens). */
export function footerFor(ledger: Ledger | null): string {
  return ledger && ledger.bytes >= FOOTER_MIN_BYTES ? `[${summaryLine(ledger)}]` : "";
}

/** The n files with the most bytes sent, largest first. */
export function biggest(ledger: Ledger, n: number): { path: string; bytes: number; ranges: [number, number][] }[] {
  const k = Math.max(0, Math.floor(Number.isFinite(n) ? n : 0));
  return Object.entries(ledger.files)
    .sort(([pa, a], [pb, b]) => b.b - a.b || (pa < pb ? -1 : pa > pb ? 1 : 0))
    .slice(0, k)
    .map(([path, f]) => ({ path, bytes: f.b, ranges: f.r }));
}
