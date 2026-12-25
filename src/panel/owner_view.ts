// owner_view.ts
//
// The inbox and status fields of GET /panel/api/state (C-147). Everything is computed from git on main;
// nothing is stored. Never throws: when anything cannot be read the fields are simply absent.

import { parse as parseYaml } from "yaml";
import type { GitHubApi } from "../api.ts";
import { APPROVALS_DIR, DEFAULT_APPROVERS, acceptedTargets, parseApproval } from "../approvals.ts";
import type { Approval } from "../approvals.ts";
import { BUILTIN_KINDS, artifactKinds, kindOfPath, parseFrontMatter } from "../artifacts.ts";
import { gatePending } from "../gate_pending.ts";
import { superseders, type Cell } from "../plan.ts";
import type { GatePending } from "../gate_pending.ts";
import { approversOf } from "../owner_actions.ts";
import { statusView, treeFiles } from "../status_view.ts";
import type { StatusView } from "../status_view.ts";
import { genesisDue } from "../genesis_due.ts";
import type { GenesisDueIntent } from "../genesis_due.ts";
import { readTip } from "../steward.ts";
import { gateClientOf } from "./owner_wiring.ts";
import { planRows } from "./plan_rows.ts";
import type { PlanRowFile, PlanRowsInput } from "./plan_rows.ts";
import { planDueOf, readPlan } from "./plan_view.ts";
import type { PlanFile } from "./plan_view.ts";
import type { PanelInbox, PanelInboxArtifact, PanelPlan, PanelPlanRow } from "./types.ts";

const ARTIFACT_FILE_RE = /[.](md|ya?ml)$/;
const READ_MAX = 60; // proposed artifacts whose text is read for the title
const LIST_MAX = 200;

function titleOf(path: string, text: string): string {
  let data: any = null;
  if (/[.]ya?ml$/.test(path)) {
    try {
      data = parseYaml(text);
    } catch {
      data = null;
    }
  } else data = parseFrontMatter(text).data;
  return data && typeof data === "object" && typeof data.title === "string" ? data.title.trim().slice(0, 160) : "";
}

/**
 * superseders() for the planned cells that may block a next wave or a done plan. Cells are read only when an approved
 * plan has a waiting cell (a superseded cell stays waiting), and only from the lowest such id up: a replacement is
 * always newer than the cell it replaces.
 */
async function supersededFor(
  api: GitHubApi,
  repo: string,
  mainBranch: string,
  files: Record<string, string>,
  plans: PlanFile[],
  cellStates: Record<string, string>,
): Promise<Record<string, string[]>> {
  const stuck = plans
    .filter((p) => p.accepted && p.plan)
    .flatMap((p) => p.plan!.cells.map((c) => c.id))
    .filter((id) => cellStates[id] === "waiting");
  if (!stuck.length) return {};
  const num = (id: string) => Number(id.slice(2));
  const from = Math.min(...stuck.map(num));
  const idOf = (p: string) => /^cells\/(C-\d{3,})[.]yaml$/.exec(p)?.[1];
  const paths = Object.keys(files).filter((p) => {
    const id = idOf(p);
    return id !== undefined && num(id) >= from;
  });
  const text = await api.readFiles(repo, mainBranch, paths);
  const cells: Record<string, Cell> = {};
  for (const p of paths) {
    try {
      const data = parseYaml(text[p] ?? "");
      if (data && typeof data === "object") cells[idOf(p)!] = { ...data, id: idOf(p)! };
    } catch {
      // an unreadable cell replaces nothing
    }
  }
  return superseders(cells);
}

export async function ownerViewOf(
  api: GitHubApi,
  repo: string,
  mainBranch: string,
  blueprint: string | null,
  cellStates: Record<string, string>,
  clock: { now?: number; leaseMinutes?: number } = {},
): Promise<{ inbox?: PanelInbox; status?: StatusView; plans?: PanelPlanRow[] }> {
  try {
    if (!api.listTree) return {};
    const tree = await api.listTree(repo, mainBranch);
    const files = treeFiles(tree.entries);
    let config: unknown = {};
    if (blueprint) {
      try {
        config = parseYaml(blueprint) ?? {};
      } catch {
        config = {};
      }
    }
    const k = artifactKinds(config);
    const kinds = k.errors.length ? BUILTIN_KINDS : k.kinds;
    const approvers = approversOf(config);

    const approvalPaths = Object.keys(files).filter((p) => p.startsWith(APPROVALS_DIR) && /[.]ya?ml$/.test(p)).sort();
    const approvalText = approvalPaths.length ? await api.readFiles(repo, mainBranch, approvalPaths) : {};
    const approvals: Approval[] = [];
    for (const p of approvalPaths) {
      const t = approvalText[p];
      const a = typeof t === "string" ? parseApproval(t).approval : null;
      if (a) approvals.push(a);
    }

    const artifactFiles: Record<string, string> = {};
    const kindOf = new Map<string, string>();
    for (const p of Object.keys(files).sort()) {
      const kind = ARTIFACT_FILE_RE.test(p) ? kindOfPath(p, kinds) : undefined;
      if (!kind) continue;
      artifactFiles[p] = files[p];
      kindOf.set(p, kind.name);
    }
    const accepted = new Set(acceptedTargets(artifactFiles, approvals, approvers));
    const proposed = Object.keys(artifactFiles).filter((p) => !accepted.has(p));
    const decisions = [...accepted].filter((p) => kindOf.get(p) === "decision");
    const planPaths = Object.keys(artifactFiles).filter((p) => kindOf.get(p) === "plan");
    const toRead = [...new Set([...proposed.slice(0, READ_MAX), ...decisions, ...planPaths])];
    const contents: Record<string, string> = {};
    if (toRead.length) {
      const got = await api.readFiles(repo, mainBranch, toRead);
      for (const p of toRead) if (typeof got[p] === "string") contents[p] = got[p] as string;
    }

    let pending: GatePending | null = null;
    try {
      const g = await gatePending(gateClientOf(api, repo, mainBranch));
      if (g.pending) pending = g;
    } catch {
      pending = null;
    }

    const status = statusView(files, cellStates, approvals, {
      kinds,
      approvers,
      contents,
      pendingGate: pending ? pending.changed_files.length : 0,
    });

    const planFiles: PlanFile[] = [];
    const plans = new Map<string, PanelPlan>();
    const rowFiles: PlanRowFile[] = [];
    for (const p of planPaths) {
      const plan = await readPlan(p, contents[p], files[p]);
      if (plan) plans.set(p, plan);
      const who = approvers.length ? approvers : DEFAULT_APPROVERS;
      const refused = approvals.some((a) => a.target === p && a.blob === files[p] && a.verdict !== "approve" && who.includes(a.by));
      planFiles.push({ path: p, plan, accepted: accepted.has(p), refused });
      const newest = approvals.filter((a) => a.target === p && a.blob === files[p] && who.includes(a.by)).pop();
      rowFiles.push({
        id: p.slice(p.lastIndexOf("/") + 1).replace(/[.]yaml$/, ""),
        plan,
        accepted: accepted.has(p),
        ...(newest && newest.verdict !== "approve" ? { sentBack: { note: newest.note } } : {}),
      });
    }
    const intents = [...accepted]
      .filter((p) => kindOf.get(p) === "intent")
      .map((p) => p.slice(p.lastIndexOf("/") + 1).replace(/[.](md|ya?ml)$/, ""))
      .sort();
    const superseded = await supersededFor(api, repo, mainBranch, files, planFiles, cellStates);
    const planDue = planDueOf(intents, planFiles, cellStates, superseded);

    // Only the due id can be claimed, so only its branch is read.
    const due = planDue[0];
    let tip: PlanRowsInput["tip"] = null;
    if (due?.plan) {
      try {
        tip = (await readTip(api, repo, `plan/${due.plan}`)) ?? null;
      } catch {
        tip = null;
      }
    }
    const rows = planRows({
      plans: rowFiles,
      due,
      tip,
      cellStates,
      supersededBy: superseded,
      now: clock.now ?? Date.now(),
      leaseMinutes: clock.leaseMinutes || 60,
    });

    const genesisIntents: GenesisDueIntent[] = [];
    for (const p of Object.keys(artifactFiles).sort()) {
      if (kindOf.get(p) !== "intent") continue;
      const id = p.slice(p.lastIndexOf("/") + 1).replace(/[.](md|ya?ml)$/, "");
      if (accepted.has(p)) {
        genesisIntents.push({ id, status: "accepted" });
        continue;
      }
      const refusals = approvals.filter((a) => a.target === p && a.blob === files[p] && a.verdict !== "approve");
      if (!refusals.length) {
        genesisIntents.push({ id, status: "proposed" });
        continue;
      }
      const note = refusals[refusals.length - 1].note;
      genesisIntents.push({ id, status: "rejected", ...(note ? { rejectNote: note } : {}) });
    }
    const cellIds = new Set(Object.keys(cellStates));
    for (const p of Object.keys(files)) {
      const m = /^cells\/([^/]+)[.](md|ya?ml)$/.exec(p);
      if (m) cellIds.add(m[1]);
    }
    const genesis = genesisDue({ intents: genesisIntents, existingCellIds: [...cellIds] });

    const artifacts: Record<string, PanelInboxArtifact[]> = {};
    for (const p of proposed.slice(0, LIST_MAX)) {
      const kind = kindOf.get(p)!;
      const title = contents[p] === undefined ? "" : titleOf(p, contents[p]);
      const who = approvers.length ? approvers : DEFAULT_APPROVERS;
      const newest = approvals.filter((a) => a.target === p && a.blob === files[p] && who.includes(a.by)).pop();
      (artifacts[kind] ??= []).push({
        path: p,
        blob: files[p],
        id: p.slice(p.lastIndexOf("/") + 1).replace(/[.](md|ya?ml)$/, ""),
        ...(title ? { title } : {}),
        ...(plans.has(p) ? { plan: plans.get(p)! } : {}),
        ...(newest && newest.verdict !== "approve" ? { sentBack: { verdict: newest.verdict, note: newest.note } } : {}),
      });
    }
    const inbox: PanelInbox = {
      ...(genesis ? { genesis_due: genesis } : {}),
      ...(Object.keys(artifacts).length ? { artifacts } : {}),
      ...(planDue.length ? { plan_due: planDue } : {}),
      ...(status.decisions_in_force.length ? { decisions_in_force: status.decisions_in_force } : {}),
      ...(pending
        ? { pending_gate: { tag_sha: pending.tag_sha, main_sha: pending.main_sha, changed_files: pending.changed_files, ahead: pending.ahead } }
        : {}),
    };
    return { ...(Object.keys(inbox).length ? { inbox } : {}), status, ...(rows.length ? { plans: rows } : {}) };
  } catch {
    return {};
  }
}
