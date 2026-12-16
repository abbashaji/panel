// plan_approval.ts
//
// Owner verdicts on plan bundles (design brief 4.3, 4.5 and 6). Approve publishes the cells and writes the approval
// record in ONE commit through publishPlan; reject and change write the record only.
// Nothing here takes or stores a key: the key check belongs to the route.

import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import type { GitHubApi } from "./api.ts";
import {
  APPROVALS_DIR,
  VERDICTS,
  acceptedTargets,
  blobSha,
  nextApprovalId,
  parseApproval,
  protectedTargets,
  serialiseApproval,
  type Approval,
  type Verdict,
} from "./approvals.ts";
import { freshSnapshot, type EngineOptions } from "./common.ts";
import { publishPlan } from "./engine.ts";
import { CONFIG_PATH, approversOf, type ApproveFailure, type ApproveOptions, type ApproveRequest, type ApproveResult } from "./owner_actions.ts";
import { ownerClientOf } from "./panel/owner_wiring.ts";
import { loadCells } from "./plan.ts";
import { parsePlan, validatePlan } from "./plan_bundle.ts";

export const PLAN_TARGET_RE = /^plans\/W-\d{3,}\.yaml$/;
const DEFAULT_MAX_WAVE_CELLS = 12;

function stem(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1).replace(/[.](md|ya?ml)$/, "");
}

export async function decidePlan(
  api: GitHubApi,
  repo: string,
  opts: EngineOptions,
  request: ApproveRequest,
  options: ApproveOptions = {},
): Promise<ApproveResult> {
  const fail = (code: ApproveFailure, message: string): ApproveResult => ({ ok: false, code, message });
  const { target, by } = request;
  const verdict = String(request.verdict ?? "") as Verdict;
  const note = String(request.note ?? "").trim();
  if (!PLAN_TARGET_RE.test(target)) return fail("bad_request", "target must be plans/W-NNN.yaml");
  if (!/^[0-9a-f]{40}$/.test(String(request.blob ?? ""))) return fail("bad_request", "blob must be a 40 character sha");
  if (!VERDICTS.includes(verdict)) return fail("bad_request", "verdict must be approve, reject or change");
  if (verdict !== "approve" && !note) return fail("bad_request", `${verdict} needs a note`);

  const client = ownerClientOf(api, repo, opts.mainBranch);
  const tree = await client.listTree();
  const blobs = tree.entries.filter((e) => e.type === "blob");
  const approvalPaths = blobs.filter((e) => e.path.startsWith(APPROVALS_DIR) && /\.ya?ml$/.test(e.path)).map((e) => e.path);
  const texts = await api.readFiles(repo, opts.mainBranch, [target, CONFIG_PATH, ...approvalPaths]);

  let config: any = {};
  const configSource = texts[CONFIG_PATH];
  if (configSource) {
    try {
      config = parseYaml(configSource) ?? {};
    } catch {
      return fail("bad_config", `${CONFIG_PATH} is not valid YAML`);
    }
  }
  const content = texts[target];
  if (content === null || content === undefined) return fail("not_found", `${target} does not exist at main`);
  const current = await blobSha(content);
  if (current !== request.blob) return fail("blob_mismatch", `${target} changed: main has ${current}, the request names ${request.blob}`);
  const approvers = approversOf(config);
  if (!approvers.includes(by)) return fail("not_approver", `${by} is not an approver`);

  const id = nextApprovalId(approvalPaths);
  const approval: Approval = {
    id,
    target,
    blob: current,
    kind: "plan",
    verdict,
    by,
    at: (options.now?.() ?? new Date()).toISOString(),
    note,
  };
  const text = serialiseApproval(approval);
  if (!parseApproval(text).approval) return fail("invalid_approval", "the approval record does not validate");
  const path = `${APPROVALS_DIR}${id}.yaml`;

  if (verdict !== "approve") {
    try {
      const { sha } = await client.commitFiles([{ path, content: text }], `approval ${id}: ${verdict} ${target}`, tree.head);
      return { ok: true, approval, path, commit: sha };
    } catch {
      return fail("commit_refused", "the commit was refused");
    }
  }

  const parsed = parsePlan(target, content);
  if (!parsed.ok) return fail("invalid_artifact", parsed.errors.join("; "));
  const plan = parsed.plan;

  const snap = await freshSnapshot(api, repo, opts, 0);
  if (typeof snap === "string" || snap.mainOid !== tree.head) return fail("commit_refused", "main changed while it was read");
  const loaded = loadCells(snap.cellFiles);
  if (loaded.errors.length) return fail("invalid_artifact", loaded.errors.slice(0, 8).join("; "));

  const approvals: Approval[] = [];
  for (const p of approvalPaths) {
    const a = parseApproval(texts[p] ?? "").approval;
    if (a) approvals.push(a);
  }
  const shas: Record<string, string> = {};
  for (const e of blobs) shas[e.path] = e.sha;
  const acceptedIds = acceptedTargets(shas, approvals, approvers).map(stem);
  const configured = Array.isArray(config.protected_paths) ? config.protected_paths.filter((p: unknown): p is string => typeof p === "string") : [];
  const highest = Object.keys(loaded.cells).reduce((max, c) => Math.max(max, Number(/^C-(\d+)$/.exec(c)?.[1] ?? 0)), 0);
  const max = config.max_wave_cells;
  const errors = validatePlan(plan, {
    existingCells: loaded.cells,
    acceptedIds,
    protectedPaths: [...configured, ...protectedTargets(approvals)],
    maxWaveCells: typeof max === "number" && max > 0 ? max : DEFAULT_MAX_WAVE_CELLS,
    firstCellId: `C-${String(highest + 1).padStart(3, "0")}`,
  });
  if (!acceptedIds.includes(plan.intent)) errors.push(`${plan.id}: intent '${plan.intent}' is not accepted`);
  if (errors.length) return fail("invalid_artifact", errors.slice(0, 8).join("; "));

  const cells = plan.cells.map((c) => ({ id: String(c.id), yaml: stringifyYaml(c, { version: "1.1", lineWidth: 0 }) }));
  let reply: string;
  try {
    reply = await publishPlan(api, repo, opts, { cells, message: `approve ${plan.id} (${id})` }, { files: [{ path, content: text }], expectMain: tree.head });
  } catch {
    return fail("commit_refused", "the commit was refused");
  }
  if (/^PUBLISH_FAILED/.test(reply)) return fail("commit_refused", reply);
  if (!/^OK\b/.test(reply)) return fail("invalid_artifact", reply);
  const tip = await api.branchTip(repo, opts.mainBranch).catch(() => null);
  return { ok: true, approval, path, commit: tip?.oid ?? "" };
}
