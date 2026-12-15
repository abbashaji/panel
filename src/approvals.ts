// approvals.ts
//
// Content-addressed approvals (docs/v2/design-brief.md 4.3 and 5, decisions OD-4 and OD-5).
// Pure: no file, network or Node-only imports.

import { parse as parseYaml, stringify as stringifyYaml } from "yaml";

export const VERDICTS = ["approve", "reject", "change"] as const;
export type Verdict = (typeof VERDICTS)[number];

export interface Approval {
  id: string;
  target: string;
  blob: string;
  kind: string;
  verdict: Verdict;
  by: string;
  at: string;
  note: string;
}

export const APPROVALS_DIR = "approvals/";
/** The single identity every owner grant carries today (OD-7). */
export const DEFAULT_APPROVERS = ["owner"];

export function parseApproval(source: string): { approval: Approval | null; errors: string[] } {
  let data: any;
  try {
    data = parseYaml(source);
  } catch (e) {
    return { approval: null, errors: [`invalid YAML (${String((e as Error).message).split("\n")[0]})`] };
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    return { approval: null, errors: ["approval must be a mapping"] };
  }
  const errors: string[] = [];
  const str = (k: string): string => {
    const v = data[k];
    if (typeof v === "string" && v.trim()) return v;
    errors.push(`${k} is required and must be text`);
    return "";
  };
  const approval: Approval = {
    id: str("id"),
    target: str("target"),
    blob: str("blob"),
    kind: str("kind"),
    verdict: str("verdict") as Verdict,
    by: str("by"),
    at: str("at"),
    note: typeof data.note === "string" ? data.note : "",
  };
  if (approval.id && !/^A-\d{4,}$/.test(approval.id)) errors.push("id must look like A-0001");
  if (approval.blob && !/^[0-9a-f]{40}$/.test(approval.blob)) errors.push("blob must be a 40 character sha");
  if (approval.verdict && !VERDICTS.includes(approval.verdict)) errors.push("verdict must be approve, reject or change");
  if (approval.at && Number.isNaN(Date.parse(approval.at))) errors.push("at must be a date");
  return { approval: errors.length ? null : approval, errors };
}

export function serialiseApproval(a: Approval): string {
  const { id, target, blob, kind, verdict, by, at, note } = a;
  return stringifyYaml({ id, target, blob, kind, verdict, by, at, note }, { lineWidth: 0 });
}

/** The sha git gives a blob with this text. */
export async function blobSha(content: string): Promise<string> {
  const encoder = new TextEncoder();
  const body = encoder.encode(content);
  const head = encoder.encode(`blob ${body.length}\0`);
  const all = new Uint8Array(head.length + body.length);
  all.set(head);
  all.set(body, head.length);
  const digest = await crypto.subtle.digest("SHA-1", all);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function idNumber(id: string): number {
  const m = /A-(\d+)(?:\.ya?ml)?$/.exec(id);
  return m ? Number(m[1]) : 0;
}

/** Next free id, given existing ids or approval file paths. */
export function nextApprovalId(existing: Iterable<string>): string {
  let max = 0;
  for (const id of existing) max = Math.max(max, idNumber(id));
  return `A-${String(max + 1).padStart(4, "0")}`;
}

/**
 * files: path -> CURRENT blob sha (as in a git tree; use blobSha for text).
 * A target is accepted if the newest record by an approver for that sha is an approve.
 */
export function acceptedTargets(
  files: Record<string, string>,
  approvals: Approval[],
  approvers: string[] = DEFAULT_APPROVERS,
): string[] {
  const allowed = new Set(approvers.length ? approvers : DEFAULT_APPROVERS);
  const newest = new Map<string, Approval>();
  for (const a of approvals) {
    if (!allowed.has(a.by) || !Object.prototype.hasOwnProperty.call(files, a.target)) continue;
    if (files[a.target] !== a.blob) continue;
    const prev = newest.get(a.target);
    const diff = prev ? Date.parse(a.at) - Date.parse(prev.at) || idNumber(a.id) - idNumber(prev.id) : 1;
    if (diff > 0) newest.set(a.target, a);
  }
  return [...newest.values()]
    .filter((a) => a.verdict === "approve")
    .map((a) => a.target)
    .sort();
}

/** Every target ever approved, plus the approvals folder. A changed file stays protected. */
export function protectedTargets(approvals: Approval[]): string[] {
  const targets = approvals.filter((a) => a.verdict === "approve").map((a) => a.target);
  return [...[...new Set(targets)].sort(), APPROVALS_DIR];
}
