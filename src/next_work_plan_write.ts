// next_work_plan_write.ts: write and submit a claimed plan item W-NNN (docs/v2/design-brief.md 4.4 and 4.5). Follows next_work_genesis.ts.
// - apply_changes writes only plans/W-NNN.yaml on plan/W-NNN, the branch next_work claimed.
// - submit_cell runs parsePlan and validatePlan (plan_bundle.ts) against current main and the accepted artifacts; any error = no pull request.
// - preflight and ci_result answer for a W id (a plan has no acceptance commands).

import type { GitHubApi, Snapshot } from "./api.ts";
import { applyChanges, type Op } from "./apply.ts";
import { APPROVALS_DIR, DEFAULT_APPROVERS, acceptedTargets, parseApproval, type Approval } from "./approvals.ts";
import { errText, loadPlan, type EngineOptions } from "./common.ts";
import { dueOf, planBranchOf } from "./next_work_plan.ts";
import { approversOf } from "./owner_actions.ts";
import { loadConfig } from "./plan.ts";
import { parsePlan, validatePlan } from "./plan_bundle.ts";
import { treeFiles } from "./status_view.ts";
import { parse as parseYaml } from "yaml";

const NL = String.fromCharCode(10);
const ARTIFACT_RE = /^(?:intents\/I-\d{3,}\.md|plans\/W-\d{3,}\.yaml)$/;

export const isPlanId = (id: unknown): boolean => typeof id === "string" && /^W-\d{3,}$/.test(id);
export const planFileOf = (id: string): string => `plans/${id}.yaml`;

export const planPreflightText = (id: string): string => `NOT_NEEDED ${id}: a plan item has no acceptance commands; submit_cell checks the plan file against main.`;

export async function planApply(api: GitHubApi, repo: string, opts: EngineOptions, args: { cell_id: string; base: string; message: string; next: string; ops: Op[] }): Promise<string> {
  const snap = await api.snapshot(repo, opts.mainBranch, 0);
  const protectedPaths = [...loadConfig(snap.blueprint).cfg.protected_paths, APPROVALS_DIR];
  return applyChanges(api, repo, opts, args, { branch: planBranchOf(args.cell_id), files: [planFileOf(args.cell_id)], protectedPaths });
}

/** Intents and plans on main whose current blob has an approve by an approver: their paths and ids. */
async function acceptedOf(api: GitHubApi, repo: string, opts: EngineOptions, snap: Snapshot): Promise<{ ids: string[]; paths: string[] }> {
  if (!api.listTree) return { ids: [], paths: [] };
  const files = treeFiles((await api.listTree(repo, opts.mainBranch)).entries);
  const approvalPaths = Object.keys(files).filter((p) => p.startsWith(APPROVALS_DIR) && /[.]ya?ml$/.test(p)).sort();
  let config: unknown = {};
  try {
    config = snap.blueprint ? (parseYaml(snap.blueprint) ?? {}) : {};
  } catch {
    config = {};
  }
  const configured = approversOf(config);
  const approvers = configured.length ? configured : DEFAULT_APPROVERS;
  const texts = approvalPaths.length ? await api.readFiles(repo, opts.mainBranch, approvalPaths) : {};
  const approvals: Approval[] = [];
  for (const p of approvalPaths) {
    const t = texts[p];
    const a = typeof t === "string" ? parseApproval(t).approval : null;
    if (a) approvals.push(a);
  }
  const artifacts: Record<string, string> = {};
  for (const p of Object.keys(files)) if (ARTIFACT_RE.test(p)) artifacts[p] = files[p];
  const paths = acceptedTargets(artifacts, approvals, approvers);
  const ids = paths.map((p) => /([IW]-\d{3,})\.(?:md|yaml)$/.exec(p)?.[1]).filter((x): x is string => !!x);
  return { ids, paths };
}

async function checkPlan(api: GitHubApi, repo: string, opts: EngineOptions, id: string, text: string): Promise<string[]> {
  const parsed = parsePlan(planFileOf(id), text);
  if (!parsed.ok) return parsed.errors;
  const plan = parsed.plan;
  const snap = await api.snapshot(repo, opts.mainBranch, 0);
  // A repository with no cells yet makes loadPlan report errors: that is the normal state for the first plan, so they are not a reason to refuse.
  const loaded = loadPlan(repo, snap, opts);
  const accepted = await acceptedOf(api, repo, opts, snap);
  // The due plan on main says which cell id the plan starts at; without it, start after the highest existing cell.
  const due = await dueOf(api, repo, opts, snap, loaded).catch(() => null);
  const mine = due && due.res.planId === id ? due.res : null;
  const highest = Math.max(0, ...Object.keys(loaded.cells).map((c) => Number(c.slice(2)) || 0));
  const max = Number((loaded.cfg as { max_wave_cells?: number }).max_wave_cells);
  const errors = validatePlan(plan, {
    existingCells: loaded.cells,
    acceptedIds: accepted.ids,
    protectedPaths: [...loaded.cfg.protected_paths, ...accepted.paths],
    maxWaveCells: max > 0 ? max : Number.MAX_SAFE_INTEGER,
    firstCellId: mine ? mine.firstCellId : `C-${String(highest + 1).padStart(3, "0")}`,
  });
  if (mine && plan.intent !== mine.intent) errors.push(`${id}: intent ${plan.intent} is not the intent this plan item was claimed for (${mine.intent})`);
  return errors;
}

export async function planSubmit(api: GitHubApi, repo: string, opts: EngineOptions, args: { cell_id: string; summary: string }): Promise<string> {
  const id = args.cell_id;
  const branch = planBranchOf(id);
  const file = planFileOf(id);
  if (!(await api.branchTip(repo, branch))) return `NOT_CLAIMED ${id}: there is no branch ${branch}. Call next_work first.`;
  const existing = await api.findPr(repo, branch);
  if (existing?.state === "open") return `PR #${existing.number} already open; call ci_result`;
  const changed = (await api.compare(repo, opts.mainBranch, branch)).files;
  if (!changed.length) return `NOTHING_TO_SUBMIT ${id}: the branch has no changes compared with ${opts.mainBranch}`;
  const errors: string[] = changed.filter((p) => p !== file).map((p) => `${p}: not allowed in a plan item (only ${file})`);
  const text = (await api.readFiles(repo, branch, [file]))[file];
  if (typeof text !== "string") errors.push(`${file}: the plan file is missing on ${branch}`);
  else errors.push(...(await checkPlan(api, repo, opts, id, text)));
  if (errors.length) return `REJECTED (no pull request opened)${NL}${errors.slice(0, 10).map((e) => `- ${e}`).join(NL)}`;
  try {
    const pr = await api.createPr(repo, { title: `plan(${id}): plan for the accepted intent`, head: branch, base: opts.mainBranch, body: String(args.summary ?? "").slice(0, 2000) });
    return `PR #${pr.number} opened (${changed.length} file${changed.length === 1 ? "" : "s"}); call ci_result`;
  } catch (e) {
    const again = await api.findPr(repo, branch);
    if (again?.state === "open") return `PR #${again.number} already open; call ci_result`;
    return `ERROR: could not open the pull request: ${errText(e)}`;
  }
}

export async function planStatus(api: GitHubApi, repo: string, id: string): Promise<string> {
  const pr = await api.findPr(repo, planBranchOf(id));
  if (!pr) return `NO_RUN ${id}: no pull request yet. Call submit_cell (it validates the plan file).`;
  if (pr.merged) return `MERGED #${pr.number}: ${id} is done.`;
  return pr.state === "open" ? `PENDING ${id}: PR #${pr.number} is open and not merged yet. End your turn.` : `CLOSED ${id}: PR #${pr.number} was closed without a merge.`;
}
