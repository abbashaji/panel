// Phase 0 gate core: a port of tools/cell_gate.py (the oracle) as plain functions, no CLI.
// Rules come from src/plan.ts; files and git from engine/io.ts. Messages match the Python line for line.
import { spawnSync } from "node:child_process";
import { constants } from "node:os";
import { join } from "node:path";
import { BRANCH_RE, hardDeps, matches, pyRepr, slist, superseders, unmergedBlockers, validate } from "../src/plan.ts";
import type { Cell, Config } from "../src/plan.ts";
import { APPROVALS_DIR, protectedTargets } from "../src/approvals.ts";
import { changedFiles, changedPathsExact, git, mergedFromGit, readApprovals, readCells, readConfigStrict } from "./io.ts";

export const MAX_SUMMARY_LINES = 30;

export interface AcceptanceResult {
  index: number;
  cmd: string;
  rc: number;
  tail?: string;
}

export interface StaticResult {
  cid: string | null;
  cell: Cell | null;
  problems: string[];
  cfg: Config;
}

// Python str.splitlines() line boundaries.
const LINE_BREAK = /\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/;

/** The last n lines of text (surrounding whitespace stripped first), joined with newlines. */
export function tail(text: string, n = 20): string {
  return text.trim().split(LINE_BREAK).slice(-n).join("\n");
}

const ERROR_LINE = /^\s*(e: |error\b|✖ )|error (TS|CS)\d+|: error: |^FAILED |\) FAILED$| > .+ FAILED$/;

/** tail(), but error lines that the tail would drop are kept in front of it, at most half of n. */
export function excerpt(text: string, n = 20): string {
  const lines = text.trim().split(LINE_BREAK);
  if (lines.length <= n) return lines.join("\n");
  const early = lines.slice(0, -n).filter((l) => ERROR_LINE.test(l));
  const head = [...new Set(early)].slice(0, Math.floor(n / 2)).map((l) => l.slice(0, 300));
  return [...head, ...lines.slice(-(n - head.length))].join("\n");
}

/**
 * Hard dependencies that are not satisfied. A superseded dependency that never merged itself is satisfied once
 * every cell that supersedes it is merged, following a chain of replacements.
 */
export function unmergedDeps(cell: Cell, cells: Record<string, Cell>, merged: Iterable<string>): string[] {
  const sup = superseders(cells);
  const done = new Set(merged);
  return hardDeps(cell).filter((d) => unmergedBlockers(d, sup, done).length > 0);
}

/**
 * Problems for changed paths that the approval records protect. The records come from the trusted checkout only,
 * so a PR cannot forge or remove one. A record that cannot be read fails the check.
 */
export function approvalProblems(trusted: string, changed: string[]): string[] {
  const { records, errors } = readApprovals(trusted);
  const problems = errors.map((e) => `invalid approval record ${e}`);
  const targets = protectedTargets(records.map((r) => r.approval));
  for (const f of changed) {
    const target = targets.find((t) => (t.endsWith("/") ? f.startsWith(t) : f === t));
    if (target === undefined) continue;
    const inFolder = target === APPROVALS_DIR;
    const ids = records
      .filter((r) => (inFolder ? r.path === f : protectedTargets([r.approval]).includes(target)))
      .map((r) => r.approval.id);
    const id = ids.length ? ` (approval ${ids.join(", ")})` : "";
    problems.push(`${inFolder ? "approval records are owner-only" : "approved file changed"}: ${f}${id}`);
  }
  return problems;
}

/**
 * preflight=true is a mid-work dry run (no PR yet): the title, "no files changed" and "missing output" checks are
 * skipped. Paths, protected files and dependencies still apply.
 */
export function staticCheck(
  trusted: string,
  work: string,
  branch: string,
  title: string,
  baseRef: string,
  preflight = false,
): StaticResult {
  const cfg = readConfigStrict(trusted);
  const { cells, errors } = readCells(join(trusted, "cells"));
  const problems = [...errors];
  let cid: string | null = null;

  const m = BRANCH_RE.exec(branch);
  if (!m) {
    problems.push(`branch ${pyRepr(branch)} must be cell/C-NNN`);
  } else {
    cid = m[1];
    if (!Object.hasOwn(cells, cid)) {
      problems.push(`${cid} is not in the plan`);
      cid = null;
    }
  }
  const cell = cid ? cells[cid] : null;
  if (!cid || !cell) return { cid, cell: null, problems, cfg };

  if (!preflight && !title.startsWith(`cell(${cid}):`)) problems.push(`PR title must start with 'cell(${cid}):'`);
  const { errors: planErrors } = validate(cells, cfg);
  problems.push(...planErrors.slice(0, 3).map((e) => `plan invalid: ${e}`));
  const merged = mergedFromGit(work, baseRef);
  if (merged.has(cid)) problems.push(`${cid} is already merged`);
  const unmerged = unmergedDeps(cell, cells, merged);
  if (unmerged.length) problems.push("dependencies not merged yet: " + unmerged.join(", "));

  const changed = changedFiles(work, baseRef);
  if (!changed.length && !preflight) problems.push("PR changes no files");
  const allowed = slist(cell, "allowed_paths");
  for (const f of changed) {
    if (matches(f, cfg.protected_paths)) problems.push(`protected file changed: ${f}`);
    else if (!matches(f, allowed)) problems.push(`outside allowed_paths: ${f}`);
  }
  problems.push(...approvalProblems(trusted, changedPathsExact(work, baseRef)));
  for (const o of preflight ? [] : slist(cell, "outputs")) {
    try {
      git(work, ["cat-file", "-e", `HEAD:${o}`]);
    } catch {
      problems.push(`missing output: ${o}`);
    }
  }
  return { cid, cell, problems, cfg };
}

/** Runs cmd through the shell. Exit 124 and 'timed out after Ns' on timeout; the output tail only on failure. */
export function runCmd(cmd: string, cwd: string, timeoutS: number): [number, string] {
  const r = spawnSync(cmd, {
    shell: true,
    cwd,
    encoding: "utf8",
    timeout: timeoutS * 1000,
    killSignal: "SIGKILL",
    maxBuffer: 1024 * 1024 * 1024,
  });
  if (r.error) {
    if ((r.error as NodeJS.ErrnoException).code === "ETIMEDOUT") return [124, `timed out after ${timeoutS}s`];
    throw r.error;
  }
  const rc = r.status ?? (r.signal ? -(constants.signals[r.signal] ?? 0) : 1);
  return [rc, rc ? excerpt(`${r.stdout ?? ""}\n${r.stderr ?? ""}`, 40) : ""];
}

/** One short verdict with ALL failures: [lines, ok]. */
export function summarize(
  label: string,
  problems: string[],
  results: AcceptanceResult[],
  nCmds: number,
  acceptanceRan: boolean,
): [string[], boolean] {
  const failed = results.filter((r) => r.rc !== 0);
  const ran = new Set(results.map((r) => r.index));
  const missing: number[] = [];
  if (acceptanceRan && !problems.length) for (let i = 0; i < nCmds; i++) if (!ran.has(i)) missing.push(i);
  if (problems.length || failed.length || missing.length) {
    const out = [`FAIL ${label}`, ...problems.slice(0, 10).map((p) => `- ${p}`)];
    const per = failed.length <= 1 ? 20 : Math.max(5, Math.floor((MAX_SUMMARY_LINES - 8) / failed.length));
    for (const r of failed) {
      out.push(`- acceptance failed (exit ${r.rc}): ${r.cmd}`);
      if (r.tail) out.push(excerpt(r.tail, per));
    }
    for (const i of missing) out.push(`- acceptance command #${i} produced no result (job crashed or was cancelled)`);
    return [out.join("\n").split(LINE_BREAK).slice(0, MAX_SUMMARY_LINES + 5), false];
  }
  const extra = acceptanceRan ? ` (acceptance ${results.length}/${nCmds})` : " (acceptance not run)";
  return [[`PASS ${label}${extra}`], true];
}
