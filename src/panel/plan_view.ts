// plan_view.ts
//
// What the Inbox shows of a plan bundle, and when a plan is due (docs/v2/design-brief.md 4.4). Nothing is stored.

import { blobSha } from "../approvals.ts";
import { parsePlan } from "../plan_bundle.ts";
import { planDueAll, type PlanDuePlan } from "../plan_due.ts";
import type { PanelPlan, PanelPlanCell, PanelPlanDue } from "./types.ts";

const CELL_ID = /^C-\d{3,}$/;

function strings(v: unknown): string[] | null {
  if (v === undefined || v === null) return [];
  return Array.isArray(v) && v.every((x) => typeof x === "string") ? (v as string[]) : null;
}

/** null when anything the owner must see cannot be read in full. */
function cellOf(c: any): PanelPlanCell | null {
  const paths = strings(c.allowed_paths);
  const after = strings(c.after);
  const steps: unknown = c.acceptance;
  if (!paths?.length || !after || !Array.isArray(steps) || !steps.length) return null;
  const commands: string[] = [];
  for (const s of steps) {
    if (typeof s?.cmd !== "string") return null;
    commands.push(s.cmd);
  }
  const inputs: unknown[] = Array.isArray(c.inputs) ? c.inputs : [];
  const fromInputs = inputs
    .flatMap((i) => (i && typeof i === "object" ? Object.values(i) : [i]))
    .filter((v): v is string => typeof v === "string" && CELL_ID.test(v));
  return {
    id: c.id,
    title: typeof c.title === "string" ? c.title : "",
    dependencies: [...new Set([...after, ...fromInputs])],
    allowed_paths: paths,
    commands,
  };
}

/** The plan of exactly the blob the owner would approve, or null. */
export async function readPlan(path: string, text: string | undefined, blob: string): Promise<PanelPlan | null> {
  try {
    if (text === undefined || (await blobSha(text)) !== blob) return null;
    const parsed = parsePlan(path, text);
    if (!parsed.ok) return null;
    const cells = parsed.plan.cells.map(cellOf);
    if (cells.some((c) => !c)) return null;
    return { intent: parsed.plan.intent, continues: parsed.plan.continues, cells: cells as PanelPlanCell[] };
  } catch {
    return null;
  }
}

export interface PlanFile {
  path: string;
  plan: PanelPlan | null;
  accepted: boolean;
  /** this version has a reject or change record */
  refused: boolean;
}

const numberOf = (path: string) => Number(/(\d+)[.]yaml$/.exec(path)?.[1] ?? 0);
const stemOf = (path: string) => path.slice(path.lastIndexOf("/") + 1).replace(/[.]yaml$/, "");

/** Empty when a live plan cannot be read: its intent is unknown, so nothing can be said. */
export function planDueOf(
  intents: string[],
  plans: PlanFile[],
  cellStates: Record<string, string>,
  supersededBy: Record<string, string[]> = {},
): PanelPlanDue[] {
  if (plans.some((p) => (p.accepted || !p.refused) && !p.plan)) return [];
  const known: PlanDuePlan[] = plans
    .filter((p) => p.plan)
    .sort((a, b) => numberOf(a.path) - numberOf(b.path))
    .map((p) => ({
      id: stemOf(p.path),
      intent: p.plan!.intent,
      continues: p.plan!.continues,
      status: p.accepted ? "approved" : p.refused ? "rejected" : "proposed",
      cellIds: p.plan!.cells.map((c) => c.id),
    }));
  const due = planDueAll({
    acceptedIntentIds: intents,
    plans: known,
    mergedCellIds: Object.keys(cellStates).filter((c) => ["done", "merged"].includes(cellStates[c])),
    existingCellIds: Object.keys(cellStates),
    supersededBy,
  });
  return due.map((res, i): PanelPlanDue => {
    const last = known.filter((p) => p.intent === res.intent).pop();
    const claim = i === 0 ? { plan: res.planId } : {};
    if (!last) return { intent: res.intent, reason: "no_plan", ...claim };
    if (last.status === "rejected") return { intent: res.intent, reason: "rejected", ...claim };
    return { intent: res.intent, reason: "next_wave", after: last.id, ...claim };
  });
}
