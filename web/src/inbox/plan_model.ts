// Pure view logic of plans in the Inbox. Type imports only, so node --test can import it.
import type { PanelInboxArtifact, PanelPlanCell, PanelPlanDue } from "../core/types";

export function isPlan(kind: string, item: PanelInboxArtifact): boolean {
  return kind === "plan" || item.plan !== undefined;
}

/** A plan whose cells cannot be shown gets no Approve button. */
export function canApprove(kind: string, item: PanelInboxArtifact): boolean {
  return !isPlan(kind, item) || (item.plan?.cells.length ?? 0) > 0;
}

/** The cell graph as steps: a cell comes after every dependency inside the plan. Cells in a cycle come last. */
export function planSteps(cells: PanelPlanCell[]): PanelPlanCell[][] {
  const inPlan = new Set(cells.map((c) => c.id));
  const placed = new Set<string>();
  const steps: PanelPlanCell[][] = [];
  let left = cells;
  while (left.length) {
    let step = left.filter((c) => c.dependencies.every((d) => !inPlan.has(d) || placed.has(d)));
    if (!step.length) step = left;
    steps.push(step);
    for (const c of step) placed.add(c.id);
    left = left.filter((c) => !placed.has(c.id));
  }
  return steps;
}

/** Makes control and direction characters visible, so a command cannot look unlike what will run. */
export function visible(text: string): string {
  return text.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

export function dueText(due: PanelPlanDue): string {
  if (due.reason === "next_wave") return `${due.intent}: every cell of ${due.after} is merged. The next wave needs a plan.`;
  if (due.reason === "rejected") return `${due.intent}: the last plan was sent back. A new plan is needed.`;
  return `${due.intent} is approved and has no plan yet.`;
}
