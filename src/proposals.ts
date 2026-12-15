// proposals.ts
//
// Pure functions for proposals (docs/v2/proposals.md): parse, status, validation, summaries. No I/O.

import { parse as parseYaml } from "yaml";
import { ID_RE, acceptanceCmds, loadCells, loadConfig, slist, validate } from "./plan.ts";

export const PROPOSAL_DIR = "proposals";
export const MAX_PROPOSAL_CELLS = 12;

export interface ProposalCell {
  id: string;
  yaml: string;
}

export interface Proposal {
  wave: string;
  title: string;
  final: boolean;
  cells: ProposalCell[];
  problems: string[];
}

export type ProposalStatus = "proposed" | "published" | "partial";

export interface CellSummary {
  id: string;
  title: string;
  after: string[];
  outputs: string[];
  allowed_paths: string[];
  commands: string[];
}

function baseName(path: string): string {
  const i = path.lastIndexOf("/");
  return i < 0 ? path : path.slice(i + 1);
}

function idNumber(id: string): number {
  return parseInt(id.slice(2), 10);
}

/** files: file name inside proposals/<wave>/ -> text. */
export function parseProposal(wave: string, files: Record<string, string>): Proposal {
  const problems: string[] = [];
  let title = "";
  let final = false;
  const cells: ProposalCell[] = [];

  const byName: Record<string, string> = {};
  for (const [path, text] of Object.entries(files)) byName[baseName(path)] = text;

  const md = byName["PROPOSAL.md"];
  if (md === undefined) {
    problems.push("PROPOSAL.md is missing");
  } else {
    for (const line of md.split(/\r?\n/)) {
      if (line.startsWith("# ")) {
        title = line.slice(2).trim();
        break;
      }
    }
    const m = /^\s*Final:\s*(yes|no)\s*$/im.exec(md);
    final = m ? m[1].toLowerCase() === "yes" : false;
  }

  for (const name of Object.keys(byName).sort()) {
    if (!name.endsWith(".yaml")) continue;
    const stem = name.slice(0, -".yaml".length);
    const text = byName[name];
    let data: unknown;
    try {
      data = parseYaml(text);
    } catch {
      problems.push(`${name}: unreadable id (invalid YAML)`);
      cells.push({ id: stem, yaml: text });
      continue;
    }
    const id = data !== null && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>).id : undefined;
    if (typeof id !== "string" || id === "") {
      problems.push(`${name}: unreadable id (no 'id' string in the file)`);
    } else if (id !== stem) {
      problems.push(`${name}: file must be named after its own id '${id}' (expected ${id}.yaml)`);
    }
    cells.push({ id: stem, yaml: text });
  }

  return { wave, title, final, cells, problems };
}

export function proposalStatus(cellIds: string[], existingIds: Iterable<string>): ProposalStatus {
  const existing = new Set(existingIds);
  const n = cellIds.filter((id) => existing.has(id)).length;
  if (n === 0) return "proposed";
  return n === cellIds.length ? "published" : "partial";
}

/**
 * blueprint: text of blueprint.yaml (or null). cellFiles: file name inside cells/ -> text (existing cells).
 */
export function validateProposal(args: {
  blueprint: string | null | undefined;
  cellFiles: Record<string, string>;
  proposal: Proposal;
}): { errors: string[]; warnings: string[] } {
  const { blueprint, cellFiles, proposal } = args;
  const errors: string[] = [...proposal.problems];

  const existingIds: string[] = [];
  for (const name of Object.keys(cellFiles)) {
    const m = /^(C-\d{3,})\.yaml$/.exec(name);
    if (m) existingIds.push(m[1]);
  }
  const highest = existingIds.reduce((mx, id) => Math.max(mx, idNumber(id)), 0);
  const existingSet = new Set(existingIds);

  if (proposal.cells.length === 0) errors.push("proposal has no cells");
  if (proposal.cells.length > MAX_PROPOSAL_CELLS) {
    errors.push(`${proposal.cells.length} cells exceeds the maximum of ${MAX_PROPOSAL_CELLS}`);
  }

  for (const c of proposal.cells) {
    if (existingSet.has(c.id)) {
      errors.push(`${c.id}: id already exists in cells/ (proposal ids must be new)`);
    } else if (ID_RE.test(c.id) && idNumber(c.id) <= highest) {
      errors.push(`${c.id}: id must be greater than the highest existing id C-${String(highest).padStart(3, "0")}`);
    }
  }

  const { cfg, errors: cfgErrors } = loadConfig(blueprint);
  errors.push(...cfgErrors);

  const files: Record<string, string> = { ...cellFiles };
  for (const c of proposal.cells) if (!existingSet.has(c.id)) files[`${c.id}.yaml`] = c.yaml;
  const { cells, errors: loadErrors } = loadCells(files);
  errors.push(...loadErrors);

  const { errors: planErrors, warnings } = validate(cells, cfg);
  errors.push(...planErrors);

  if (!proposal.final && proposal.cells.length > 0) {
    const ids = proposal.cells.map((c) => c.id).filter((id) => ID_RE.test(id));
    if (ids.length > 0) {
      const last = ids.reduce((a, b) => (idNumber(b) > idNumber(a) ? b : a));
      const title = cells[last]?.title;
      if (typeof title !== "string" || !title.startsWith("Plan wave")) {
        errors.push(`${last}: the last cell must have a title starting 'Plan wave' unless the proposal is Final: yes`);
      }
    }
  }

  return { errors: [...new Set(errors)], warnings };
}

export function summarizeProposal(proposal: Proposal): CellSummary[] {
  return proposal.cells.map((pc) => {
    const { cells } = loadCells({ [`${pc.id}.yaml`]: pc.yaml });
    const c = cells[pc.id] ?? { id: pc.id };
    return {
      id: pc.id,
      title: typeof c.title === "string" ? c.title : "",
      after: slist(c, "after"),
      outputs: slist(c, "outputs"),
      allowed_paths: slist(c, "allowed_paths"),
      commands: acceptanceCmds(c),
    };
  });
}
