// Node-only file and git layer for the TypeScript gate. The Worker never imports this file.
// Mirrors load_config, load_cells, git and merged_from_git in tools/blueprintlib.py; the rules live in src/plan.ts.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { loadCells, loadConfig, mergedFromSubjects } from "../src/plan.ts";
import type { Cell, Config } from "../src/plan.ts";
import { APPROVALS_DIR, parseApproval } from "../src/approvals.ts";
import type { Approval } from "../src/approvals.ts";

/** root/blueprint.yaml if present, else defaults. A YAML problem never throws; loadConfig falls back to defaults. */
export function readConfig(root: string): Config {
  const p = join(root, "blueprint.yaml");
  const text = existsSync(p) ? readFileSync(p, "utf8") : null;
  return loadConfig(text).cfg;
}

/** readConfig for the gate: throws where load_config crashes (broken or non-mapping blueprint.yaml), never silent defaults. */
export function readConfigStrict(root: string): Config {
  const p = join(root, "blueprint.yaml");
  const { cfg, errors } = loadConfig(existsSync(p) ? readFileSync(p, "utf8") : null);
  if (errors.length) throw new Error(errors.join("; "));
  return cfg;
}

/** Reads the C-*.yaml files of cellsDir (sorted by name) like load_cells; problems are reported in errors. */
export function readCells(cellsDir: string): { cells: Record<string, Cell>; errors: string[] } {
  let isDir = false;
  try {
    isDir = statSync(cellsDir).isDirectory();
  } catch {
    isDir = false;
  }
  if (!isDir) {
    const shown = cellsDir.length > 1 ? cellsDir.replace(/\/+$/, "") : cellsDir;
    return { cells: {}, errors: [`${shown}: cells directory not found`] };
  }
  const files: Record<string, string> = {};
  for (const name of readdirSync(cellsDir)) {
    if (!name.startsWith("C-") || !name.endsWith(".yaml")) continue;
    const p = join(cellsDir, name);
    if (!statSync(p).isFile()) continue;
    files[name] = readFileSync(p, "utf8");
  }
  return loadCells(files);
}

/** Runs `git -C root args`; with check, throws an Error carrying stderr when git exits non-zero. Returns stdout. */
export function git(root: string, args: string[], check = true): string {
  const r = spawnSync("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: 1024 * 1024 * 1024 });
  if (r.error) {
    if (check) throw new Error(`git ${args.join(" ")} failed: ${r.error.message}`);
    return "";
  }
  if (check && r.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${(r.stderr ?? "").trim()}`);
  }
  return r.stdout ?? "";
}

/** Cell ids whose squash-merge subject starts with `cell(C-NNN)` on ref (each id once). */
export function mergedFromGit(root: string, ref: string): Set<string> {
  const out = git(root, ["log", ref, "--format=%s"]);
  return mergedFromSubjects(out.split(/\r?\n/));
}

/** Files changed between baseRef and HEAD (merge-base diff), renames reported as delete plus add. */
export function changedFiles(root: string, baseRef: string): string[] {
  const out = git(root, ["diff", "--name-only", "--no-renames", `${baseRef}...HEAD`]);
  return out.split(/\r?\n/).filter((l) => l !== "");
}

/** Like changedFiles, but with the exact path names (git quotes non-ASCII names without -z). */
export function changedPathsExact(root: string, baseRef: string): string[] {
  const out = git(root, ["diff", "--name-only", "--no-renames", "-z", `${baseRef}...HEAD`]);
  return out.split("\0").filter((p) => p !== "");
}

export interface ApprovalRecord {
  /** Repo-relative path of the record file. */
  path: string;
  approval: Approval;
}

/** The *.yaml / *.yml records below root/approvals/. A missing folder is empty; a broken record is an error. */
export function readApprovals(root: string): { records: ApprovalRecord[]; errors: string[] } {
  const records: ApprovalRecord[] = [];
  const errors: string[] = [];
  const walk = (rel: string): void => {
    for (const e of readdirSync(join(root, rel), { withFileTypes: true })) {
      const path = `${rel}${e.name}`;
      if (e.isDirectory()) walk(`${path}/`);
      else if (/\.ya?ml$/.test(e.name)) {
        const r = parseApproval(readFileSync(join(root, path), "utf8"));
        if (r.approval) records.push({ path, approval: r.approval });
        else errors.push(`${path}: ${r.errors.join("; ")}`);
      }
    }
  };
  if (existsSync(join(root, APPROVALS_DIR))) walk(APPROVALS_DIR);
  records.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { records, errors: errors.sort() };
}
