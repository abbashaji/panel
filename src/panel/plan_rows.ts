// plan_rows.ts
//
// One row per plan id for PanelState.plans (C-391). Pure: no IO.

import { isFeedback, isRelease, subjectOf } from "../trailers.ts";
import type { PanelPlan, PanelPlanDue, PanelPlanRow } from "./types.ts";

export interface PlanRowFile {
  id: string;
  plan: PanelPlan | null;
  accepted: boolean;
  /** the newest verdict for this blob, when it is not an approval */
  sentBack?: { note?: string };
}

export interface PlanRowsInput {
  plans: PlanRowFile[];
  /** the first entry of the shared plan-due rule: the only one that can be claimed */
  due?: PanelPlanDue;
  /** tip of branch plan/<due.plan>, or null */
  tip: { message: string; committedDate: string } | null;
  cellStates: Record<string, string>;
  supersededBy: Record<string, string[]>;
  now: number;
  leaseMinutes: number;
}

const numberOf = (id: string) => Number(/(\d+)$/.exec(id)?.[1] ?? 0);

function dueRow(input: PlanRowsInput, id: string, intent: string): PanelPlanRow {
  const row: PanelPlanRow = { id, intent, state: "due", cells: [], merged: 0 };
  const tip = input.tip;
  if (!tip) return row;
  if (isFeedback(tip.message)) {
    const question = subjectOf(tip.message).replace(/^feedback\([^)]*\):\s*/, "");
    return { ...row, state: "needs_you", question };
  }
  const age = (input.now - Date.parse(tip.committedDate)) / 60_000;
  return !isRelease(tip.message) && age < input.leaseMinutes ? { ...row, state: "writing" } : row;
}

export function planRows(input: PlanRowsInput): PanelPlanRow[] {
  const { cellStates, supersededBy } = input;
  const satisfied = (id: string, seen: Set<string> = new Set()): boolean => {
    if (cellStates[id] === "done" || cellStates[id] === "merged") return true;
    const by = supersededBy[id];
    if (!by?.length || seen.has(id)) return false;
    const path = new Set(seen).add(id);
    return by.every((x) => satisfied(x, path));
  };
  const rows: PanelPlanRow[] = [];
  for (const p of input.plans) {
    if (!p.plan) continue;
    const cells = p.plan.cells.map((c) => c.id);
    const merged = cells.filter((c) => satisfied(c)).length;
    const state = p.accepted ? (merged === cells.length ? "done" : "building") : p.sentBack ? "sent_back" : "waiting";
    rows.push({
      id: p.id,
      intent: p.plan.intent,
      state,
      ...(p.plan.continues ? { continues: true } : {}),
      cells,
      merged,
      ...(state === "sent_back" && p.sentBack?.note ? { note: p.sentBack.note } : {}),
    });
  }
  const due = input.due;
  if (due?.plan && !rows.some((r) => r.id === due.plan)) rows.push(dueRow(input, due.plan, due.intent));
  return rows.sort((a, b) => numberOf(a.id) - numberOf(b.id));
}
