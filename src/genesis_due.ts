// Genesis-due computation (design brief 4.4). Pure: no IO.

export type IntentStatus = 'proposed' | 'accepted' | 'rejected';

export interface GenesisDueIntent {
  id: string;
  status: IntentStatus;
  rejectNote?: string;
}

export interface GenesisDueInput {
  intents: GenesisDueIntent[];
  existingCellIds: string[];
}

export interface GenesisDueResult {
  intentId: string;
  rejectNote?: string;
}

function idNumber(id: string): number {
  const m = /^[A-Za-z]+-(\d+)$/.exec(id);
  return m ? Number(m[1]) : -1;
}

export function genesisDue(input: GenesisDueInput): GenesisDueResult | null {
  if (input.existingCellIds.length > 0) return null;
  if (input.intents.some((i) => i.status !== 'rejected')) return null;

  // Every intent left is rejected; the highest id carries the binding note.
  const latest = [...input.intents].sort((a, b) => idNumber(a.id) - idNumber(b.id)).pop();
  const next = latest ? Math.max(0, idNumber(latest.id)) + 1 : 1;

  const result: GenesisDueResult = { intentId: `I-${String(next).padStart(3, '0')}` };
  if (latest?.rejectNote !== undefined) result.rejectNote = latest.rejectNote;
  return result;
}
