// Gate for genesis items (decision OD-4): a PR from branch genesis/I-NNN may change only intents/I-NNN.md and the
// context files listed in blueprint.yaml, must pass validateGenesisOutput (src/genesis.ts) against the settings of
// the base (trusted) checkout, and merges with the subject genesis(I-NNN):. Other branches go to plan_gate.ts.
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";
import { DEFAULT_PROTECTED, matches } from "../src/plan.ts";
import { validateGenesisOutput } from "../src/genesis.ts";
import type { ChangedFile } from "../src/genesis.ts";
import { approvalProblems } from "./gate_core.ts";
import type { StaticResult } from "./gate_core.ts";
import { changedPathsExact, readConfigStrict } from "./io.ts";
import { staticCheckAny as staticCheckPlanOrCell } from "./plan_gate.ts";

export const GENESIS_BRANCH_RE = /^genesis\/(I-\d{3,})$/;

/** The context settings of the trusted blueprint.yaml. A missing budget allows no context bytes (fail closed). */
function readContext(trusted: string): { context: string[]; budgetKb: number } {
  const p = join(trusted, "blueprint.yaml");
  const d = existsSync(p) ? parseYaml(readFileSync(p, "utf8")) : null;
  const context = Array.isArray(d?.context) ? d.context.filter((c: unknown): c is string => typeof c === "string") : [];
  const kb = d?.context_budget_kb;
  return { context, budgetKb: typeof kb === "number" && kb > 0 ? kb : 0 };
}

/** Static check of a genesis/I-NNN branch. The returned cell is always null: a genesis item has no commands. */
export function genesisCheck(
  trusted: string,
  work: string,
  branch: string,
  title: string,
  baseRef: string,
  preflight = false,
): StaticResult {
  const cfg = readConfigStrict(trusted);
  const iid = GENESIS_BRANCH_RE.exec(branch)?.[1] ?? null;
  if (!iid) return { cid: null, cell: null, problems: [`branch '${branch}' must be genesis/I-NNN`], cfg };
  const problems: string[] = [];

  if (!preflight && !title.startsWith(`genesis(${iid}):`)) problems.push(`PR title must start with 'genesis(${iid}):'`);

  const changed = changedPathsExact(work, baseRef);
  if (!changed.length) {
    if (!preflight) problems.push("PR changes no files");
    return { cid: iid, cell: null, problems, cfg };
  }
  const protectedNow = [...DEFAULT_PROTECTED, ...cfg.protected_paths];
  const files: ChangedFile[] = [];
  for (const path of changed) {
    if (matches(path, protectedNow)) {
      problems.push(`protected file changed: ${path}`);
      continue;
    }
    // A deleted file has no content. A symlink is never followed: it could point outside the checkout.
    const stat = lstatSync(join(work, path), { throwIfNoEntry: false });
    if (stat && !stat.isFile()) problems.push(`not a regular file: ${path}`);
    files.push({ path, content: stat?.isFile() ? readFileSync(join(work, path), "utf8") : "" });
  }
  problems.push(...approvalProblems(trusted, changed));

  // The intent as it is on main (the trusted base checkout), for the owner's-words identity rule.
  const basePath = join(trusted, "intents", `${iid}.md`);
  const baseStat = lstatSync(basePath, { throwIfNoEntry: false });
  const baseIntent = baseStat?.isFile() ? readFileSync(basePath, "utf8") : null;

  const result = validateGenesisOutput({ itemId: iid, ...readContext(trusted), files, baseIntent });
  if (!result.ok) problems.push(...result.errors);
  return { cid: iid, cell: null, problems, cfg };
}

/** The gate entry point: genesis/ branches go to genesisCheck, everything else to plan_gate's staticCheckAny. */
export function staticCheckAny(
  trusted: string,
  work: string,
  branch: string,
  title: string,
  baseRef: string,
  preflight = false,
): StaticResult {
  if (GENESIS_BRANCH_RE.test(branch)) return genesisCheck(trusted, work, branch, title, baseRef, preflight);
  return staticCheckPlanOrCell(trusted, work, branch, title, baseRef, preflight);
}
