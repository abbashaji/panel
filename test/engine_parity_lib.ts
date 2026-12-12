// Parity harness: builds one scenario in temporary git repos and runs tools/cell_gate.py and engine/gate.ts on it.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const ENV = {
  ...process.env,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.com",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.com",
  PYTHONDONTWRITEBYTECODE: "1",
};

export interface Spec {
  /** file stem -> cell object (written as JSON, which is YAML) or raw text; null: no cells directory */
  cells: Record<string, object | string> | null;
  blueprint?: string;
  /** extra files on main */
  base?: Record<string, string>;
  /** files written on the cell branch */
  changes: Record<string, string>;
  /** extra commit subjects on main */
  merged?: string[];
}

export interface Dirs {
  tmp: string;
  trusted: string;
  work: string;
}

export interface CheckJson {
  label: string;
  problems: string[];
  cmds: string[];
  timeout: unknown;
}

export interface Run {
  code: number | null;
  stdout: string;
  stderr: string;
  check: CheckJson | null;
  output: Record<string, unknown> | null;
}

export interface Options {
  mode: "check" | "all";
  branch: string;
  title: string;
  preflight: boolean;
}

function git(cwd: string, ...args: string[]): void {
  const r = spawnSync("git", args, { cwd, env: ENV, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`);
}

function write(root: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text, "utf8");
  }
}

/** Bare remote, trusted clone of main and a work clone on cell/C-001 that has origin/main. */
export function buildScenario(spec: Spec): Dirs {
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), "parity-")));
  const remote = join(tmp, "remote.git");
  const trusted = join(tmp, "trusted");
  const work = join(tmp, "work");
  git(tmp, "init", "--bare", "--quiet", remote);
  git(remote, "symbolic-ref", "HEAD", "refs/heads/main");
  git(tmp, "clone", "--quiet", remote, trusted);
  git(trusted, "symbolic-ref", "HEAD", "refs/heads/main");
  const files: Record<string, string> = { "README.md": "base\n", ...spec.base };
  if (spec.blueprint !== undefined) files["blueprint.yaml"] = spec.blueprint;
  for (const [stem, cell] of Object.entries(spec.cells ?? {})) {
    files[`cells/${stem}.yaml`] = typeof cell === "string" ? cell : JSON.stringify(cell);
  }
  write(trusted, files);
  git(trusted, "add", "-A");
  git(trusted, "commit", "--quiet", "-m", "plan");
  for (const subject of spec.merged ?? []) git(trusted, "commit", "--quiet", "--allow-empty", "-m", subject);
  git(trusted, "push", "--quiet", "origin", "main");
  git(tmp, "clone", "--quiet", remote, work);
  git(work, "checkout", "--quiet", "-b", "cell/C-001");
  write(work, spec.changes);
  git(work, "add", "-A");
  git(work, "commit", "--quiet", "--allow-empty", "-m", "work");
  return { tmp, trusted, work };
}

/** --github-output lines as key -> value; matrix is parsed as JSON. */
function parseOutput(text: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const line of text.split("\n").filter((l) => l !== "")) {
    const eq = line.indexOf("=");
    const key = line.slice(0, eq);
    const value = line.slice(eq + 1);
    out[key] = key === "matrix" ? JSON.parse(value) : value;
  }
  return out;
}

function run(program: string, script: string, args: string[], dirs: Dirs, name: string): Run {
  const outDir = join(dirs.tmp, `out-${name}`);
  mkdirSync(outDir, { recursive: true });
  const checkFile = join(outDir, "check.json");
  const outputFile = join(outDir, "github-output");
  const r = spawnSync(program, [join(ROOT, script), ...args, "--check-file", checkFile, "--github-output", outputFile], {
    cwd: dirs.tmp,
    env: ENV,
    encoding: "utf8",
  });
  // The YAML parser detail differs by library (PyYAML versus npm yaml): see the C-127 note.
  const clean = (s: string): string =>
    s.replaceAll(dirs.tmp, "<TMP>").replace(/invalid YAML \([^\n]*\)/g, "invalid YAML (<parser message>)");
  let check: CheckJson | null = null;
  if (existsSync(checkFile)) {
    check = JSON.parse(readFileSync(checkFile, "utf8")) as CheckJson;
    check.problems = check.problems.map(clean);
  }
  const output = existsSync(outputFile) ? parseOutput(readFileSync(outputFile, "utf8")) : null;
  return { code: r.status, stdout: clean(r.stdout), stderr: r.stderr, check, output };
}

export function runPython(args: string[], dirs: Dirs, name: string): Run {
  return run("python3", "tools/cell_gate.py", args, dirs, `py-${name}`);
}

export function runTs(args: string[], dirs: Dirs, name: string): Run {
  return run(process.execPath, "engine/gate.ts", args, dirs, `ts-${name}`);
}

/** Runs both implementations with the same flags: [python, typescript]. */
export function runBoth(dirs: Dirs, o: Options): [Run, Run] {
  const args = ["--mode", o.mode, "--trusted", dirs.trusted, "--work", dirs.work, "--branch", o.branch, "--title", o.title];
  if (o.preflight) args.push("--preflight");
  return [runPython(args, dirs, o.mode), runTs(args, dirs, o.mode)];
}

export function compare(py: Run, ts: Run): void {
  const context = `\npython stderr: ${py.stderr}\nts stderr: ${ts.stderr}`;
  assert.equal(ts.code, py.code, `exit code${context}`);
  assert.equal(ts.stdout, py.stdout, `stdout${context}`);
  assert.deepEqual(ts.check, py.check, `check.json${context}`);
  assert.deepEqual(ts.output, py.output, `--github-output${context}`);
}
