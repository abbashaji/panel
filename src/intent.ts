// intent.ts
//
// Intent artifact: intents/I-NNN.md (docs/v2/design-brief.md section 5).
// Pure: no IO. Follows the kind conventions of artifacts.ts.

import { BUILTIN_KINDS, kindOfPath, parseFrontMatter } from "./artifacts.ts";

export interface Intent {
  id: string;
  title: string;
  body: string;
}

export type IntentResult = { ok: true; intent: Intent } | { ok: false; errors: string[] };

function text(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

export function parseIntent(path: string, source: string): IntentResult {
  const kind = BUILTIN_KINDS.intent;
  const found = kindOfPath(path, BUILTIN_KINDS);
  if (!found || found.name !== kind.name || !/\.md$/.test(path)) {
    return { ok: false, errors: [`${path}: not an intent file (expected ${kind.dir}/${kind.prefix}-NNN.md)`] };
  }
  const parsed = parseFrontMatter(source);
  if (!parsed.data) return { ok: false, errors: [`${path}: ${parsed.error}`] };
  const data = parsed.data;
  const errors: string[] = [];
  const fail = (m: string) => errors.push(`${path}: ${m}`);
  const stem = path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/, "");
  const id = text(data.id);
  if (id !== stem) fail("id must equal the file name");
  if (!new RegExp(`^${kind.prefix}-\\d{3,}$`).test(id)) fail(`id must look like ${kind.prefix}-001`);
  if (data.kind !== kind.name) fail(`kind must be ${kind.name}`);
  const title = text(data.title);
  if (!title) fail("title is required");
  const body = parsed.body.trim();
  if (!body) fail("body is required");
  if (errors.length) return { ok: false, errors };
  return { ok: true, intent: { id, title, body } };
}
