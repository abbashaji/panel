// plan_view.ts
//
// What the Inbox shows of a plan bundle, and when a plan is due (docs/v2/design-brief.md 4.4). Nothing is stored.

import { blobSha } from "../approvals.ts";
import { parsePlan } from "../plan_bundle.ts";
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
export function planDueOf(intents: string[], plans: PlanFile[], cellStates: Record<string, string>): PanelPlanDue[] {
  const live = plans.filter((p) => p.accepted || !p.refused);
  if (live.some((p) => !p.plan)) return [];
  const due: PanelPlanDue[] = [];
  for (const intent of intents) {
    const mine = live.filter((p) => p.plan!.intent === intent).sort((a, b) => numberOf(a.path) - numberOf(b.path));
    const last = mine[mine.length - 1];
    if (!last) {
      const refused = plans.some((p) => p.refused && p.plan?.intent === intent);
      due.push({ intent, reason: refused ? "rejected" : "no_plan" });
    } else if (last.accepted && last.plan!.continues && last.plan!.cells.every((c) => ["done", "merged"].includes(cellStates[c.id]))) {
      due.push({ intent, reason: "next_wave", after: stemOf(last.path) });
    }
  }
  return due;
}
