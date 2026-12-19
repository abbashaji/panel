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
  /** The content of the intent file on main (the trusted base), or null/undefined when main has none. */
  baseIntent?: string | null;
}

/** The heading of the block that holds the owner's idea verbatim (decision N1). */
export const OWNER_WORDS_HEADING = "## Owner's words";
/** The most bytes (UTF-8) the owner's words block may hold (decision N1). */
export const OWNER_WORDS_MAX_BYTES = 4096;

/** The block from the line '## Owner's words' up to the next line starting with '## ' (or the end), or null. */
export function extractOwnerWordsBlock(source: string): string | null {
  const start = /^## Owner's words[ \t]*\r?$/m.exec(source);
  if (!start) return null;
  const rest = source.slice(start.index + start[0].length);
  const next = /^## /m.exec(rest);
  const end = next ? start.index + start[0].length + next.index : source.length;
  // Line breaks at the end belong to the gap before the next heading, not to the owner's words.
  return source.slice(start.index, end).replace(/[\r\n]+$/, "");
}

/**
 * Rule of decision N1 for intents/I-001.md: the owner's words block stays at most OWNER_WORDS_MAX_BYTES bytes, and
 * when main has the file it stays byte-identical to main's block. Pure. Returns the problems, each naming its rule.
 */
export function ownerWordsProblems(path: string, work: string, base: string | null | undefined): string[] {
  const problems: string[] = [];
  const block = extractOwnerWordsBlock(work);
  if (block !== null) {
    const bytes = new TextEncoder().encode(block).length;
    if (bytes > OWNER_WORDS_MAX_BYTES) {
      problems.push(`${path}: rule 'owner's words at most ${OWNER_WORDS_MAX_BYTES} bytes': the block has ${bytes} bytes`);
    }
  }
  if (base !== null && base !== undefined) {
    const baseBlock = extractOwnerWordsBlock(base);
    if (baseBlock !== null && block !== baseBlock) {
      problems.push(
        block === null
          ? `${path}: rule 'owner's words stay unchanged': the '${OWNER_WORDS_HEADING}' block was deleted`
          : `${path}: rule 'owner's words stay unchanged': the '${OWNER_WORDS_HEADING}' block differs from main`,
      );
    }
  }
  return problems;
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
    if (intentPath === "intents/I-001.md") errors.push(...ownerWordsProblems(intentPath, intentSource, input.baseIntent));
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
