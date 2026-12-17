// genesis.ts
//
// Genesis item output validator (docs/v2/design-brief.md sections 4.6 and 4.9).
// Pure: no IO. Reports every error at once.

import { parseIntent } from "./intent.ts";

export interface ChangedFile {
  path: string;
  content: string;
}

export interface GenesisInput {
  /** The genesis item id, for example I-001. */
  itemId: string;
  /** The ordered context file paths from blueprint.yaml. */
  context: string[];
  /** The context size budget in KB (context_budget_kb). */
  budgetKb: number;
  /** Every file changed by the genesis branch. */
  files: ChangedFile[];
}

export type GenesisResult = { ok: true } | { ok: false; errors: string[] };

function byteLength(s: string): number {
  return new TextEncoder().encode(s).length;
}

export function validateGenesisOutput(input: GenesisInput): GenesisResult {
  const errors: string[] = [];
  const intentPath = `intents/${input.itemId}.md`;
  const byPath = new Map<string, string>();
  for (const f of input.files) byPath.set(f.path, f.content);

  // Intent: required and valid under the rules of intent.ts.
  const intentSource = byPath.get(intentPath);
  if (intentSource === undefined) {
    errors.push(`${intentPath}: required file is missing`);
  } else {
    const parsed = parseIntent(intentPath, intentSource);
    if (!parsed.ok) errors.push(...parsed.errors);
  }

  // Context files: each present and not empty; total within the budget.
  let total = 0;
  const seen = new Set<string>();
  for (const path of input.context) {
    if (seen.has(path)) continue;
    seen.add(path);
    const content = byPath.get(path);
    if (content === undefined) {
      errors.push(`${path}: context file is missing`);
    } else if (content.trim() === "") {
      errors.push(`${path}: context file is empty`);
    } else {
      total += byteLength(content);
    }
  }
  const limit = input.budgetKb * 1024;
  if (total > limit) {
    errors.push(`context files total ${total} bytes, over the budget of ${input.budgetKb} KB`);
  }

  // Any other changed path is an error.
  for (const path of byPath.keys()) {
    if (path !== intentPath && !seen.has(path)) {
      errors.push(`${path}: not allowed in a genesis item (only ${intentPath} and the context files)`);
    }
  }

  return errors.length ? { ok: false, errors } : { ok: true };
}
