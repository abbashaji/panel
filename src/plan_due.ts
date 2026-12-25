// Plan-due computation (design brief 4.4). Pure: no IO.

export type PlanStatus = 'proposed' | 'approved' | 'rejected';

export interface PlanDuePlan {
  id: string;
  intent: string;
  continues: boolean;
  status: PlanStatus;
  cellIds: string[];
  rejectNote?: string;
}

export interface PlanDueInput {
  acceptedIntentIds: string[];
  plans: PlanDuePlan[];
  mergedCellIds: string[];
  existingCellIds: string[];
  /** superseders() of src/plan.ts: a superseded cell counts as merged when every replacement does */
  supersededBy?: Record<string, string[]>;
}

export interface PlanDueResult {
  planId: string;
  intent: string;
  firstCellId: string;
  rejectNote?: string;
}

function idNumber(id: string): number {
  const m = /^[A-Za-z]+-(\d+)$/.exec(id);
  return m ? Number(m[1]) : -1;
}

function compareIds(a: string, b: string): number {
  const d = idNumber(a) - idNumber(b);
  return d !== 0 ? d : a < b ? -1 : a > b ? 1 : 0;
}

function nextId(prefix: string, used: string[]): string {
  let max = 0;
  for (const id of used) max = Math.max(max, idNumber(id));
  return `${prefix}-${String(max + 1).padStart(3, '0')}`;
}

export function planDue(input: PlanDueInput): PlanDueResult | null {
  return planDueAll(input)[0] ?? null;
}

/** One entry per due intent, in id order. Only the first can be claimed. */
export function planDueAll(input: PlanDueInput): PlanDueResult[] {
  const merged = new Set(input.mergedCellIds);
  const sup = input.supersededBy ?? {};
  const counts = (id: string, seen: Set<string> = new Set()): boolean => {
    if (merged.has(id)) return true;
    const by = sup[id];
    if (!by?.length || seen.has(id)) return false;
    const path = new Set(seen).add(id);
    return by.every((x) => counts(x, path));
  };
  const out: PlanDueResult[] = [];
  const intents = [...input.acceptedIntentIds].sort(compareIds);

  for (const intent of intents) {
    const mine = input.plans.filter((p) => p.intent === intent).sort((a, b) => compareIds(a.id, b.id));
    const latest = mine.length > 0 ? mine[mine.length - 1] : undefined;

    let due = false;
    let rejectNote: string | undefined;
    if (!latest) {
      due = true;
    } else if (latest.status === 'rejected') {
      due = true;
      rejectNote = latest.rejectNote;
    } else if (latest.status === 'approved') {
      due = latest.continues && latest.cellIds.every((c) => counts(c));
    }
    if (!due) continue;

    const usedCells = [
      ...input.existingCellIds,
      ...input.mergedCellIds,
      ...input.plans.flatMap((p) => p.cellIds),
    ];
    const result: PlanDueResult = {
      planId: nextId('W', input.plans.map((p) => p.id)),
      intent,
      firstCellId: nextId('C', usedCells),
    };
    if (rejectNote !== undefined) result.rejectNote = rejectNote;
    out.push(result);
  }
  return out;
}
