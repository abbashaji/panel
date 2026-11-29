# Token reuse in read_files

Two token savers in `read_files`. Both are plain code in the Worker: the model is never asked to write, summarize or
remember anything for them, so they cost no output tokens. The only text they add to an answer is the outline marker
line and, above 8 KB per cell, a one-line footer.

## 1. Outline instead of a whole big file (`src/outline.ts`)

When a file in a `read_files` call has **no `start` and no `end`**, has **400 lines or more**, the call does not set
**`full: true`**, and an outline exists for it, the answer for that file is:

```
--- <path> (<n> lines) OUTLINE ONLY
<line>: <declaration text, trimmed, at most 100 chars>
...
[big file: ask read_files again with start/end for the part you need, or full:true]
```

Every other case is byte for byte what it was before: files under 400 lines, any range request, `full: true`,
directory listings, and big files that have no outline.

An outline exists for these extensions (anything else gives none):

| Extension | Entries |
|---|---|
| .ts .tsx .js .mjs | lines at column 0 starting with `export`, `function` (also `async function`), `class`, `interface`, `type`, `enum`, `const` |
| .cs | type declarations (`class`, `interface`, `struct`, `enum`, `record`) and members that start with `public`, `private`, `protected` or `internal` |
| .py | `class` and `def` (also `async def`) indented by at most 4 spaces |
| .md | `#` to `####` headings outside fenced code blocks |
| .yaml .yml | top-level keys |
| .ps1 | `function` definitions |

At most 120 entries are listed. With fewer than 5 entries there is no outline and the file is sent as before.

### Why 400 lines

A 400 line file is roughly 5000 tokens; its outline is roughly 500 (rough estimates for typical source, not
measurements). Most reads of a file that size need one part of it, so the outline plus one ranged read is far cheaper
than the whole file. Note: the cell text says both "more than 400 lines" and "a 400 line file gives an outline"; the
code follows the second (400 and up, 399 unchanged), which the tests pin.

### How to get the whole file

- Ask again with `start`/`end` for the part you need (the outline gives the line numbers), or
- pass `full: true` to get the file as before. `max_lines` still applies (default 300, at most 600), so a file
  longer than that still needs ranged reads.

## 2. Read ledger per cell (`src/readledger.ts`)

After each `read_files` call that has a `cell_id`, the Worker records what the answer actually sent, in KV
(`OAUTH_KV`) under `readlog:<repo>:<cell>`, kept 7 days:

```json
{ "v": 1, "bytes": 34816, "files": { "src/engine.ts": { "b": 12000, "r": [[1, 300]], "at": 1764400000000 } } }
```

- **Recorded:** file paths, bytes sent per file (UTF-8 bytes of that file's block in the answer), the line ranges
  sent (merged; an outline adds bytes but no range), and the time of the last read. **Never file contents.**
- `bytes` is the total sent for the cell. At most 40 files are kept; when there are more, the smallest are dropped
  first (their bytes still count in the total).
- **Footer:** when the cell's total is 8 KB (8192 bytes) or more, the answer ends with one line such as
  `[read so far in this cell: 9 files, 34 KB]`. Below 8 KB nothing is added, so small reads cost no extra tokens.
- **Advisory:** nothing here throws. A KV error, a missing KV binding or an unreadable value means "no ledger": the
  answer is the same, just without a footer.
- Exports: `recordRead(kv, repo, cell, reads)`, `loadLedger(kv, repo, cell)`, `summaryLine(ledger)`,
  `biggest(ledger, n)` (largest files first), plus `footerFor(ledger)` used by `engine.readFiles`.

### Why the model writes nothing here

Any scheme that asks the model to keep notes of what it read costs output tokens on every call and can drift from
what was really sent. The ledger is computed from the answer itself, so it is exact and free to produce.

## 3. Hotspots (`src/hotfiles.ts`)

The read ledgers (section 2) show which files DIFFERENT cells keep re-reading. A short digest written once can replace
those reads, but only where the numbers say it pays.

- **Measured:** `hotFiles(kv, repo)` lists KV keys with prefix `readlog:<repo>:` (at most 100; the KV list API) and
  adds up, per path, how many cells read it and the total bytes sent. Only paths and byte counts are used; file
  contents are never stored or read. Any KV error gives `[]`.
- **Thresholds:** a path is a hotspot when it was read by **3 or more cells** with **6 KB or more** in total. At most
  **5** lines are returned, largest total first, each in the form
  `TOKEN HOTSPOT: <path> was read in <n> cells, about <KB> KB in total. A short digest doc ... would save most of it.`
- **The Steward is told:** the Steward briefing lists these lines after the problems under
  `TOKEN HOTSPOTS (optional, only if you have spare capacity)`. With no hotspot there is no heading and no lines. The
  Steward is never required to act; publishing a digest cell with `publish_plan` stays its own decision.
- **How a digest cell is written:** facts and signatures only (exports, function signatures, types, constants, what
  calls what), each with its line number so a reader can ask `read_files` for just that range. No prose history, no
  copied bodies, no opinions. Kept under 60 lines (aim for 40), e.g. `docs/digest/<name>.md`. Cells that read the
  file read the digest instead and fetch ranges of the real file only when they must change it.
