// outline.ts
//
// outlineOf(path, lines): one entry per declaration line of a file, so read_files can answer a big file with its outline
// instead of its whole text. Plain line matching per extension (no parser); the model writes nothing here.
// Entry format: '<line>: <trimmed text, at most 100 chars>'. null = no outline (other extension, or fewer than 5 entries).

export const OUTLINE_MAX_ENTRIES = 120;
export const OUTLINE_MIN_ENTRIES = 5;
const TEXT_MAX = 100;

type Matcher = (line: string) => boolean;

// .ts .tsx .js .mjs: declarations at column 0 (indented code and comments never match).
const SCRIPT = /^(?:export\b|(?:async\s+)?function\b|(?:abstract\s+)?class\b|interface\b|type\s+[A-Za-z_$]|enum\b|const\b)/;
// .cs: members that start with an access modifier, and type declarations (any indent).
const CS_ACCESS = /^\s*(?:public|private|protected|internal)\b/;
const CS_TYPE = /^\s*(?:(?:static|sealed|abstract|partial|readonly|ref|unsafe|file)\s+)*(?:class|interface|struct|enum|record)\s+[A-Za-z_@]/;
// .py: class and def with an indent of at most 4 spaces (top level and methods).
const PY = /^ {0,4}(?:async\s+def|def|class)\s+[A-Za-z_]/;
// .md: headings # to #### outside fenced code blocks.
const MD_HEADING = /^#{1,4}\s+\S/;
const MD_FENCE = /^ {0,3}(`{3,}|~{3,})/;
// .yaml .yml: top-level keys (column 0; never a list item, comment or document marker).
const YAML_KEY = /^(?:"[^"]*"|'[^']*'|[A-Za-z0-9_$./][^:#]*?)\s*:(?:\s|$)/;
// .ps1: function definitions (PowerShell keywords are case-insensitive).
const PS1 = /^\s*function\s+[\w-]+/i;

function markdown(): Matcher {
  let fence = "";
  return (line) => {
    const f = MD_FENCE.exec(line);
    if (f) {
      const mark = f[1] ?? "";
      if (!fence) fence = mark;
      else if (mark[0] === fence[0] && mark.length >= fence.length) fence = "";
      return false;
    }
    return !fence && MD_HEADING.test(line);
  };
}

const script = (): Matcher => (l) => SCRIPT.test(l);
const yaml = (): Matcher => (l) => YAML_KEY.test(l);

// A Map, not an object: an extension like "constructor" must never hit Object.prototype.
const MATCHERS = new Map<string, () => Matcher>([
  ["ts", script],
  ["tsx", script],
  ["js", script],
  ["mjs", script],
  ["cs", () => (l) => CS_ACCESS.test(l) || CS_TYPE.test(l)],
  ["py", () => (l) => PY.test(l)],
  ["md", markdown],
  ["yaml", yaml],
  ["yml", yaml],
  ["ps1", () => (l) => PS1.test(l)],
]);

/** Declaration lines of a file as '<line>: <text>' (at most 120), or null for another extension or fewer than 5 entries. */
export function outlineOf(path: string, lines: string[]): string[] | null {
  const ext = (/\.([^./\\]+)$/.exec(path)?.[1] ?? "").toLowerCase();
  const make = MATCHERS.get(ext);
  if (!make) return null;
  const match = make();
  const out: string[] = [];
  for (let i = 0; i < lines.length && out.length < OUTLINE_MAX_ENTRIES; i++) {
    const line = (lines[i] ?? "").replace(/\r$/, "");
    if (match(line)) out.push(`${i + 1}: ${line.trim().slice(0, TEXT_MAX)}`);
  }
  return out.length < OUTLINE_MIN_ENTRIES ? null : out;
}
