// status_view.ts
//
// The computed status view (docs/v2/design-brief.md 4.7, docs/v2/proposals.md Status).
// Everything is computed from the git state passed in; nothing is stored. Pure.

import { parse as parseYaml } from "yaml";
import { acceptedTargets } from "./approvals.ts";
import type { Approval } from "./approvals.ts";
import { BUILTIN_KINDS, decisionsInForce, kindOfPath, parseFrontMatter } from "./artifacts.ts";
import type { FrontMatter, Kinds } from "./artifacts.ts";

const CELL_RE = /^cells[/](C-[0-9]{3,})[.]ya?ml$/;
const PROPOSAL_FILE_RE = /^proposals[/]([^/]+)[/](.+)$/;
const PROPOSAL_CELL_RE = /^C-[0-9]{3,}[.]ya?ml$/;
const ARTIFACT_FILE_RE = /[.](md|ya?ml)$/;

/** Cell id -> state name, as computed by the plan state (src/plan.ts). */
export type CellStates = Record<string, string>;

export type ProposalStatus = "proposed" | "published" | "partial";

export interface StatusOptions {
  kinds?: Kinds;
  approvers?: string[];
  /** Text of files; needed only for accepted decisions (their rule). */
  contents?: Record<string, string>;
  /** Number of changed files between the gate tag and main (see gatePending). */
  pendingGate?: number;
}

export interface StatusView {
  cells: { total: number; by_state: Record<string, number> };
  proposals: {
    total: number;
    proposed: number;
    published: number;
    partial: number;
    waves: { wave: string; status: ProposalStatus }[];
  };
  artifacts: {
    total: number;
    proposed: number;
    accepted: number;
    by_kind: Record<string, { proposed: number; accepted: number }>;
  };
  decisions_in_force: { id: string; rule: string }[];
  /** Accepted decisions whose text was not supplied or could not be read. */
  decisions_unread: string[];
  pending_gate: number;
}

/** path -> blob sha, for the blobs of a git tree listing. */
export function treeFiles(entries: { path: string; sha: string; type: string }[]): Record<string, string> {
  const files: Record<string, string> = {};
  for (const e of entries) if (e.type === "blob") files[e.path] = e.sha;
  return files;
}

function frontOf(path: string, content: string): FrontMatter | null {
  if (!/[.]ya?ml$/.test(path)) return parseFrontMatter(content).data;
  try {
    const data = parseYaml(content);
    return typeof data === "object" && data !== null && !Array.isArray(data) ? (data as FrontMatter) : null;
  } catch {
    return null;
  }
}

function proposalStatus(ids: string[], published: Set<string>): ProposalStatus {
  const present = ids.filter((id) => published.has(id)).length;
  if (present === 0) return "proposed";
  return present === ids.length ? "published" : "partial";
}

/**
 * tree: path -> blob sha at main (see treeFiles). cellStates: from the plan state.
 * Cells present in the tree but missing from cellStates count as "unknown".
 */
export function statusView(
  tree: Record<string, string>,
  cellStates: CellStates,
  approvals: Approval[],
  options: StatusOptions = {},
): StatusView {
  const kinds = options.kinds ?? BUILTIN_KINDS;
  const paths = Object.keys(tree).sort();

  const published = new Set<string>();
  for (const p of paths) {
    const m = CELL_RE.exec(p);
    if (m) published.add(m[1]);
  }
  const stateOf = new Map<string, string>();
  for (const id of published) stateOf.set(id, "unknown");
  for (const [id, state] of Object.entries(cellStates)) stateOf.set(id, state || "unknown");
  const byState: Record<string, number> = {};
  for (const state of [...stateOf.values()].sort()) byState[state] = (byState[state] ?? 0) + 1;

  const waves = new Map<string, string[]>();
  for (const p of paths) {
    const m = PROPOSAL_FILE_RE.exec(p);
    if (!m) continue;
    if (!waves.has(m[1])) waves.set(m[1], []);
    if (PROPOSAL_CELL_RE.test(m[2])) waves.get(m[1])!.push(m[2].slice(0, m[2].indexOf(".")));
  }
  const proposalList = [...waves].map(([wave, ids]) => ({ wave, status: proposalStatus(ids, published) }));
  const countOf = (s: ProposalStatus) => proposalList.filter((p) => p.status === s).length;

  const files: Record<string, string> = {};
  const kindOf = new Map<string, string>();
  for (const p of paths) {
    const kind = ARTIFACT_FILE_RE.test(p) ? kindOfPath(p, kinds) : undefined;
    if (!kind) continue;
    files[p] = tree[p];
    kindOf.set(p, kind.name);
  }
  const accepted = new Set(acceptedTargets(files, approvals, options.approvers));
  const byKind: Record<string, { proposed: number; accepted: number }> = {};
  for (const name of Object.keys(kinds)) byKind[name] = { proposed: 0, accepted: 0 };
  for (const [p, name] of kindOf) byKind[name][accepted.has(p) ? "accepted" : "proposed"]++;

  const fronts: FrontMatter[] = [];
  const unread: string[] = [];
  for (const p of [...accepted].filter((x) => kindOf.get(x) === "decision")) {
    const content = options.contents?.[p];
    const data = content === undefined ? null : frontOf(p, content);
    if (data) fronts.push(data);
    else unread.push(p);
  }

  return {
    cells: { total: stateOf.size, by_state: byState },
    proposals: {
      total: proposalList.length,
      proposed: countOf("proposed"),
      published: countOf("published"),
      partial: countOf("partial"),
      waves: proposalList,
    },
    artifacts: { total: kindOf.size, proposed: kindOf.size - accepted.size, accepted: accepted.size, by_kind: byKind },
    decisions_in_force: decisionsInForce(fronts),
    decisions_unread: unread.sort(),
    pending_gate: options.pendingGate ?? 0,
  };
}
