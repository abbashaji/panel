// hotfiles.ts
//
// Files that many DIFFERENT cells keep re-reading, measured from the read ledgers of readledger.ts (KV readlog:<repo>:<cell>).
// Only paths and byte counts are used; file contents are never stored or read. Advisory: nothing here throws, any error gives [].

import { loadLedger, type LedgerKv } from "./readledger.ts";

/** A ledger KV that can also list keys by prefix (the Cloudflare KV list API). */
export interface HotKv extends LedgerKv {
  list(options: { prefix?: string; limit?: number }): Promise<{ keys: { name: string }[] }>;
}

export const HOT_MAX_KEYS = 100;
export const HOT_MAX_LINES = 5;
export const HOT_MIN_CELLS = 3;
export const HOT_MIN_BYTES = 6 * 1024;

/** Up to 5 'TOKEN HOTSPOT: ...' lines, biggest total first, for paths read by 3 or more cells with 6 KB or more in total. */
export async function hotFiles(kv: HotKv, repo: string): Promise<string[]> {
  try {
    const prefix = `readlog:${repo}:`;
    const listed = await kv.list({ prefix, limit: HOT_MAX_KEYS });
    const agg = new Map<string, { cells: number; bytes: number }>();
    for (const k of (listed?.keys ?? []).slice(0, HOT_MAX_KEYS)) {
      const cell = typeof k?.name === "string" && k.name.startsWith(prefix) ? k.name.slice(prefix.length) : "";
      if (!cell) continue;
      const ledger = await loadLedger(kv, repo, cell);
      if (!ledger) continue;
      for (const [path, f] of Object.entries(ledger.files)) {
        const cur = agg.get(path) ?? { cells: 0, bytes: 0 };
        cur.cells += 1;
        cur.bytes += f.b;
        agg.set(path, cur);
      }
    }
    return [...agg.entries()]
      .filter(([, a]) => a.cells >= HOT_MIN_CELLS && a.bytes >= HOT_MIN_BYTES)
      .sort(([pa, a], [pb, b]) => b.bytes - a.bytes || (pa < pb ? -1 : pa > pb ? 1 : 0))
      .slice(0, HOT_MAX_LINES)
      .map(
        ([path, a]) =>
          `TOKEN HOTSPOT: ${path} was read in ${a.cells} cells, about ${Math.round(a.bytes / 1024)} KB in total. A short digest doc (for example docs/digest/<name>.md, 40 lines) that those cells read instead would save most of it.`,
      );
  } catch {
    return [];
  }
}
