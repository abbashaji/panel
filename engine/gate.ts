// Phase 0 gate command line: a port of main() in tools/cell_gate.py (the oracle).
// Run as `node engine/gate.ts <flags>`. Stdout text and exit codes match Python; JSON files differ in whitespace only.
import { appendFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { acceptanceCmds } from "../src/plan.ts";
import { runCmd, summarize } from "./gate_core.ts";
import { staticCheckAny } from "./genesis_gate.ts";
import type { AcceptanceResult } from "./gate_core.ts";

const PROG = "gate.ts";
const MODES = ["all", "check", "run-one", "aggregate"];
const VALUE_FLAGS = [
  "mode", "trusted", "work", "branch", "title", "base-ref", "summary", "check-file", "github-output", "index",
  "result", "results-dir",
];
const BOOL_FLAGS = ["run-acceptance", "preflight"];
const USAGE = `usage: ${PROG} ${[...VALUE_FLAGS.map((f) => `[--${f} VALUE]`), ...BOOL_FLAGS.map((f) => `[--${f}]`)].join(" ")}`;

/** A command line error: usage and message on stderr, exit 2 (like argparse). */
class UsageError extends Error {}

interface Args {
  values: Record<string, string>;
  flags: Set<string>;
}

function isValue(s: string): boolean {
  return !s.startsWith("-") || s === "-" || /^-(\d+|\d*\.\d+)$/.test(s) || (s.includes(" ") && !s.startsWith("--"));
}

function parseArgs(argv: string[]): Args {
  const values: Record<string, string> = { mode: "all", "base-ref": "origin/main" };
  const flags = new Set<string>();
  const all = [...VALUE_FLAGS, ...BOOL_FLAGS];
  const unknown: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--") || arg === "--") {
      unknown.push(arg);
      continue;
    }
    const eq = arg.indexOf("=");
    const given = arg.slice(2, eq < 0 ? undefined : eq);
    const found = all.includes(given) ? [given] : all.filter((f) => f.startsWith(given));
    if (found.length > 1) {
      throw new UsageError(`ambiguous option: ${arg} could match ${found.map((f) => `--${f}`).join(", ")}`);
    }
    const name = found[0];
    if (name === undefined) {
      unknown.push(arg);
    } else if (BOOL_FLAGS.includes(name)) {
      if (eq >= 0) throw new UsageError(`argument --${name}: ignored explicit argument '${arg.slice(eq + 1)}'`);
      flags.add(name);
    } else {
      let value: string;
      if (eq >= 0) value = arg.slice(eq + 1);
      else if (i + 1 < argv.length && isValue(argv[i + 1])) value = argv[++i];
      else throw new UsageError(`argument --${name}: expected one argument`);
      if (name === "mode" && !MODES.includes(value)) {
        const choices = MODES.map((m) => `'${m}'`).join(", ");
        throw new UsageError(`argument --mode: invalid choice: '${value}' (choose from ${choices})`);
      }
      if (name === "index" && !/^\s*[+-]?\d+(_\d+)*\s*$/.test(value)) {
        throw new UsageError(`argument --index: invalid int value: '${value}'`);
      }
      values[name] = value;
    }
  }
  if (unknown.length) throw new UsageError(`unrecognized arguments: ${unknown.join(" ")}`);
  return { values, flags };
}

function writeText(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text, "utf8");
}

function emit(lines: string[], path: string | undefined): void {
  const text = lines.join("\n");
  console.log(text);
  if (path) writeText(path, text + "\n");
}

interface CheckData {
  label: string;
  problems: string[];
  cmds: string[];
  timeout: number;
}

function readCheck(path: string | undefined): CheckData {
  if (path === undefined) throw new Error("--check-file is required");
  return JSON.parse(readFileSync(path, "utf8")) as CheckData;
}

/** Every *.json below dir, ordered by path component like sorted(Path.rglob()); a missing dir yields nothing. */
function jsonFiles(dir: string): string[] {
  const found: string[][] = [];
  const walk = (parts: string[]): void => {
    let entries;
    try {
      entries = readdirSync(join(dir, ...parts), { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.isDirectory()) walk([...parts, e.name]);
      else if (e.name.endsWith(".json")) found.push([...parts, e.name]);
    }
  };
  walk([]);
  found.sort((a, b) => {
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
    }
    return a.length - b.length;
  });
  return found.map((parts) => join(dir, ...parts));
}

function runOne(values: Record<string, string>): number {
  const data = readCheck(values["check-file"]);
  if (values.index === undefined) throw new Error("--index is required");
  const index = Number(values.index.replaceAll("_", ""));
  if (!(index >= 0 && index < data.cmds.length)) {
    console.log(`no acceptance command #${index}`);
    return 1;
  }
  const cmd = data.cmds[index];
  const [rc, out] = runCmd(cmd, values.work ?? process.cwd(), data.timeout);
  if (values.result) writeText(values.result, JSON.stringify({ index, cmd, rc, tail: out }));
  console.log(`#${index} exit ${rc}: ${cmd}`);
  return rc ? 1 : 0;
}

function aggregate(values: Record<string, string>): number {
  const data = readCheck(values["check-file"]);
  const results: AcceptanceResult[] = [];
  for (const f of values["results-dir"] ? jsonFiles(values["results-dir"]) : []) {
    let r: unknown;
    try {
      r = JSON.parse(readFileSync(f, "utf8"));
    } catch (e) {
      if (e instanceof SyntaxError) continue;
      throw e;
    }
    if (typeof r === "object" && r !== null && !Array.isArray(r) && "index" in r && "rc" in r) {
      results.push(r as AcceptanceResult);
    }
  }
  const [lines, ok] = summarize(data.label, data.problems, results, data.cmds.length, true);
  emit(lines, values.summary);
  return ok ? 0 : 1;
}

function main(argv: string[]): number {
  if (argv.includes("-h") || argv.includes("--help")) {
    console.log(USAGE);
    return 0;
  }
  const { values, flags } = parseArgs(argv);
  const mode = values.mode;
  if (mode === "run-one") return runOne(values);
  if (mode === "aggregate") return aggregate(values);

  for (const req of ["trusted", "work", "branch", "title"]) {
    if (values[req] === undefined) throw new UsageError(`--${req} is required for mode ${mode}`);
  }
  const { trusted, work, branch, title } = values;
  const { cid, cell, problems, cfg } = staticCheckAny(
    trusted, work, branch, title, values["base-ref"], flags.has("preflight"),
  );
  const cmds = cell ? acceptanceCmds(cell) : [];
  const label = cid || branch;

  if (mode === "check") {
    const data: CheckData = { label, problems, cmds, timeout: cfg.acceptance_timeout_s };
    if (values["check-file"]) writeText(values["check-file"], JSON.stringify(data));
    if (values["github-output"]) {
      const runnable = !problems.length && cmds.length > 0;
      // Same text as Python json.dumps({'index': [...]}).
      const index = runnable ? cmds.map((_, i) => i).join(", ") : "";
      appendFileSync(values["github-output"], `matrix={"index": [${index}]}\nrunnable=${runnable}\n`, "utf8");
    }
    console.log(`check ${label}: ${problems.length} problem(s), ${cmds.length} acceptance command(s)`);
    for (const p of problems.slice(0, 10)) console.log(`- ${p}`);
    return 0; // the verdict job decides; a failed plan job would hide the other jobs' results
  }

  // mode all
  const runAcceptance = flags.has("run-acceptance") && !problems.length;
  const results: AcceptanceResult[] = [];
  if (runAcceptance) {
    for (const [index, cmd] of cmds.entries()) {
      const [rc, out] = runCmd(cmd, work, cfg.acceptance_timeout_s);
      results.push({ index, cmd, rc, tail: out });
      if (rc) break;
    }
  }
  const [lines, ok] = summarize(label, problems, results, cmds.length, runAcceptance);
  emit(lines, values.summary);
  return ok ? 0 : 1;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (e) {
  if (!(e instanceof UsageError)) throw e;
  console.error(`${USAGE}\n${PROG}: error: ${e.message}`);
  process.exitCode = 2;
}
