// Gate for plan items (decision OD-4): a PR from branch plan/W-NNN may change only plans/W-NNN.yaml, must pass
// parsePlan and validatePlan (src/plan_bundle.ts) against the base (trusted) checkout, and merges with the subject
// plan(W-NNN):. cell/ branches are untouched: they still go through staticCheck in gate_core.ts.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";
import { DEFAULT_PROTECTED, matches } from "../src/plan.ts";
import type { Cell } from "../src/plan.ts";
import { DEFAULT_APPROVERS, acceptedTargets, protectedTargets } from "../src/approvals.ts";
import { parsePlan, validatePlan } from "../src/plan_bundle.ts";
import { approvalProblems, staticCheck } from "./gate_core.ts";
import type { StaticResult } from "./gate_core.ts";
import { changedFiles, changedPathsExact, readApprovals, readCells, readConfigStrict } from "./io.ts";

export const PLAN_BRANCH_RE = /^plan\/(W-\d{3,})$/;
export const DEFAULT_MAX_WAVE_CELLS = 12;
const ENGINE_ARTIFACT_DIRS = ["intents", "plans", "decisions"];

/** The sha git gives a blob with these bytes. */
export function gitBlobSha(body: Buffer): string {
  return createHash("sha1").update(`blob ${body.length}\0`).update(body).digest("hex");
}

interface Settings {
  maxWaveCells: number;
  approvers: string[];
  dirs: string[];
}

/** The plan related settings of the trusted blueprint.yaml, with the defaults of design brief section 5. */
function readSettings(trusted: string): Settings {
  const p = join(trusted, "blueprint.yaml");
  let data: Record<string, any> = {};
  if (existsSync(p)) {
    const d = parseYaml(readFileSync(p, "utf8"));
    if (typeof d === "object" && d !== null && !Array.isArray(d)) data = d;
  }
  const max = data.max_wave_cells;
  const ap = data.approvers;
  const kinds = typeof data.artifact_kinds === "object" && data.artifact_kinds !== null ? data.artifact_kinds : {};
  const extra = Object.values(kinds as Record<string, any>)
    .map((k) => k?.dir)
    .filter((d): d is string => typeof d === "string" && d !== "");
  return {
    maxWaveCells: Number.isInteger(max) && max > 0 ? max : DEFAULT_MAX_WAVE_CELLS,
    approvers: Array.isArray(ap) && ap.length && ap.every((a) => typeof a === "string") ? ap : DEFAULT_APPROVERS,
    dirs: [...new Set([...ENGINE_ARTIFACT_DIRS, ...extra])],
  };
}

/** Ids (file stems such as D-001) of the artifacts in the trusted tree that carry a valid approval. */
function acceptedIds(trusted: string, s: Settings, records: ReturnType<typeof readApprovals>["records"]): string[] {
  const files: Record<string, string> = {};
  for (const dir of s.dirs) {
    const abs = join(trusted, dir);
    if (!existsSync(abs) || !statSync(abs).isDirectory()) continue;
    for (const name of readdirSync(abs).sort()) {
      if (!statSync(join(abs, name)).isFile()) continue;
      files[`${dir}/${name}`] = gitBlobSha(readFileSync(join(abs, name)));
    }
  }
  const targets = acceptedTargets(files, records.map((r) => r.approval), s.approvers);
  return targets
    .map((t) => /([^/]+?)\.[^./]+$/.exec(t)?.[1] ?? "")
    .filter((id) => /^[A-Z]+-\d+$/.test(id));
}

/** Static check of a plan/W-NNN branch. The returned cell is always null: a plan has no acceptance commands. */
export function planCheck(
  trusted: string,
  work: string,
  branch: string,
  title: string,
  baseRef: string,
  preflight = false,
): StaticResult {
  const cfg = readConfigStrict(trusted);
  const wid = PLAN_BRANCH_RE.exec(branch)?.[1] ?? null;
  if (!wid) return { cid: null, cell: null, problems: [`branch '${branch}' must be plan/W-NNN`], cfg };
  const target = `plans/${wid}.yaml`;
  const { cells, errors } = readCells(join(trusted, "cells"));
  const problems = [...errors];

  if (!preflight && !title.startsWith(`plan(${wid}):`)) problems.push(`PR title must start with 'plan(${wid}):'`);

  const changed = changedFiles(work, baseRef);
  if (!changed.length && !preflight) problems.push("PR changes no files");
  const protectedNow = [...DEFAULT_PROTECTED, ...cfg.protected_paths];
  for (const f of changed) {
    if (matches(f, protectedNow)) problems.push(`protected file changed: ${f}`);
    else if (f !== target) problems.push(`outside ${target}: ${f}`);
  }
  const { records } = readApprovals(trusted);
  problems.push(...approvalProblems(trusted, changedPathsExact(work, baseRef)));

  const file = join(work, target);
  if (!existsSync(file)) {
    if (!preflight) problems.push(`missing output: ${target}`);
    return { cid: wid, cell: null, problems, cfg };
  }
  const parsed = parsePlan(target, readFileSync(file, "utf8"));
  if (!parsed.ok) {
    problems.push(...parsed.errors);
    return { cid: wid, cell: null, problems, cfg };
  }

  const s = readSettings(trusted);
  const approved = protectedTargets(records.map((r) => r.approval)).map((t) => (t.endsWith("/") ? `${t}**` : t));
  const nums = Object.keys(cells).map((id) => Number(id.slice(2)));
  const first = (nums.length ? Math.max(...nums) : 0) + 1;
  problems.push(
    ...validatePlan(parsed.plan, {
      existingCells: cells as Record<string, Cell>,
      acceptedIds: acceptedIds(trusted, s, records),
      protectedPaths: [...new Set([...protectedNow, ...approved])],
      maxWaveCells: s.maxWaveCells,
      firstCellId: `C-${String(first).padStart(3, "0")}`,
    }),
  );
  return { cid: wid, cell: null, problems, cfg };
}

/** The gate entry point: plan/ branches go to planCheck, everything else to the unchanged staticCheck. */
export function staticCheckAny(
  trusted: string,
  work: string,
  branch: string,
  title: string,
  baseRef: string,
  preflight = false,
): StaticResult {
  if (PLAN_BRANCH_RE.test(branch)) return planCheck(trusted, work, branch, title, baseRef, preflight);
  return staticCheck(trusted, work, branch, title, baseRef, preflight);
}
