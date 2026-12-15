// artifacts.ts
//
// Artifact kinds, front matter and validators (docs/v2/design-brief.md 4.3 and 5).
// Pure: no file, network or Node-only imports, so the Worker and the engine share it.

import { parse as parseYaml } from "yaml";

export interface ArtifactKind {
  name: string;
  dir: string;
  prefix: string;
  approval: "owner";
  onApprove?: string;
}

export type Kinds = Record<string, ArtifactKind>;
export type FrontMatter = Record<string, unknown>;

export const BUILTIN_KINDS: Kinds = {
  intent: { name: "intent", dir: "intents", prefix: "I", approval: "owner" },
  plan: { name: "plan", dir: "plans", prefix: "W", approval: "owner", onApprove: "publish" },
  decision: { name: "decision", dir: "decisions", prefix: "D", approval: "owner" },
};

export const RULE_MAX = 160;

function isMapping(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function text(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

/** Built-in kinds plus the artifact_kinds table of an already parsed blueprint config. */
export function artifactKinds(config: unknown): { kinds: Kinds; errors: string[] } {
  const kinds: Kinds = {};
  for (const [name, k] of Object.entries(BUILTIN_KINDS)) kinds[name] = { ...k };
  const errors: string[] = [];
  const table = isMapping(config) ? config.artifact_kinds : undefined;
  if (table === undefined || table === null) return { kinds, errors };
  if (!isMapping(table)) return { kinds, errors: ["artifact_kinds: must be a mapping"] };
  for (const [name, raw] of Object.entries(table)) {
    const where = `artifact_kinds.${name}`;
    if (!/^[a-z][a-z0-9_-]*$/.test(name) || !isMapping(raw)) {
      errors.push(`${where}: needs a lower-case name and a mapping`);
      continue;
    }
    const base = Object.prototype.hasOwnProperty.call(BUILTIN_KINDS, name) ? BUILTIN_KINDS[name] : undefined;
    const dir = text(raw.dir ?? base?.dir).replace(/\/+$/, "");
    const prefix = text(raw.id ?? base?.prefix);
    const approval = raw.approval ?? "owner";
    const onApprove = text(raw.on_approve ?? base?.onApprove);
    if (!/^[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*$/.test(dir) || dir === "approvals" || dir === "cells") {
      errors.push(`${where}: invalid dir`);
    } else if (!/^[A-Z]+$/.test(prefix)) {
      errors.push(`${where}: id must be upper-case letters`);
    } else if (approval !== "owner") {
      errors.push(`${where}: approval must be owner`);
    } else {
      kinds[name] = { name, dir, prefix, approval: "owner", ...(onApprove ? { onApprove } : {}) };
    }
  }
  const all = Object.values(kinds);
  for (let i = 0; i < all.length; i++) {
    for (let j = 0; j < i; j++) {
      if (all[i].dir === all[j].dir) errors.push(`artifact_kinds.${all[i].name}: dir already used by ${all[j].name}`);
      if (all[i].prefix === all[j].prefix) errors.push(`artifact_kinds.${all[i].name}: id already used by ${all[j].name}`);
    }
  }
  return { kinds, errors };
}

export function kindOfPath(path: string, kinds: Kinds): ArtifactKind | undefined {
  const dir = path.slice(0, Math.max(path.lastIndexOf("/"), 0));
  return Object.values(kinds).find((k) => k.dir === dir);
}

/** Markdown with a leading --- block. data is null when there is no valid mapping. */
export function parseFrontMatter(source: string): { data: FrontMatter | null; body: string; error?: string } {
  const lines = source.replace(/^\uFEFF/, "").split(/\r?\n/);
  const isFence = (l: string) => l.trimEnd() === "---";
  const end = lines.findIndex((l, i) => i > 0 && isFence(l));
  if (!isFence(lines[0]) || end < 0) return { data: null, body: source, error: "missing front matter" };
  const body = lines.slice(end + 1).join("\n");
  return { ...parseMapping(lines.slice(1, end).join("\n")), body };
}

function parseMapping(source: string): { data: FrontMatter | null; error?: string } {
  let data: unknown;
  try {
    data = parseYaml(source);
  } catch (e) {
    return { data: null, error: `invalid YAML (${String((e as Error).message).split("\n")[0]})` };
  }
  return isMapping(data) ? { data } : { data: null, error: "front matter must be a mapping" };
}

/** supersedes as a list; accepts one id or a list of ids. */
export function supersededIds(data: FrontMatter): string[] {
  const s = data.supersedes;
  if (s === undefined || s === null) return [];
  return (Array.isArray(s) ? s : [s]).map(String);
}

/** .yaml files (plans) are one YAML mapping; everything else carries front matter. */
export function validateArtifact(
  path: string,
  source: string,
  kinds: Kinds,
  existingIds: Iterable<string>,
): { data: FrontMatter | null; errors: string[] } {
  const kind = kindOfPath(path, kinds);
  if (!kind) return { data: null, errors: [`${path}: not in an artifact folder`] };
  const parsed = /\.ya?ml$/.test(path) ? parseMapping(source) : parseFrontMatter(source);
  const data = parsed.data;
  if (!data) return { data: null, errors: [`${path}: ${parsed.error}`] };
  const errors: string[] = [];
  const fail = (m: string) => errors.push(`${path}: ${m}`);
  const stem = path.slice(path.lastIndexOf("/") + 1).replace(/\.(md|ya?ml)$/, "");
  const id = text(data.id);
  if (id !== stem) fail("id must equal the file name");
  if (!new RegExp(`^${kind.prefix}-\\d{3,}$`).test(id)) fail(`id must look like ${kind.prefix}-001`);
  if (data.kind !== kind.name) fail(`kind must be ${kind.name}`);
  if (!text(data.title)) fail("title is required");
  if (kind.name === "decision") {
    const rule = text(data.rule);
    if (!rule) fail("rule is required");
    else if (/[\r\n]/.test(rule)) fail("rule must be one line");
    else if (rule.length > RULE_MAX) fail(`rule must be at most ${RULE_MAX} characters`);
  }
  const known = new Set(existingIds);
  for (const old of supersededIds(data)) {
    if (old === id || !known.has(old)) fail(`supersedes must name an existing other id, got ${old}`);
  }
  return { data, errors };
}

/** Input: the front matter of the ACCEPTED decisions only. */
export function decisionsInForce(accepted: FrontMatter[]): { id: string; rule: string }[] {
  const dropped = new Set(accepted.flatMap((d) => supersededIds(d).filter((s) => s !== d.id)));
  return accepted
    .map((d) => ({ id: text(d.id), rule: text(d.rule) }))
    .filter((d) => d.id && !dropped.has(d.id))
    .sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }));
}
