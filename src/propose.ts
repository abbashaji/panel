// propose.ts
//
// Write a chat's plan as a proposal under proposals/<wave>/ (docs/v2/proposals.md). It never writes cells/:
// the owner publishes or rejects the proposal in the panel.

import type { GitHubApi } from "./api.ts";
import { NOT_INIT, freshSnapshot, oneLine, type EngineOptions } from "./common.ts";
import { ID_RE } from "./plan.ts";
import { PROPOSAL_DIR, parseProposal, proposalStatus, summarizeProposal, validateProposal, type Proposal, type ProposalCell } from "./proposals.ts";

const MAX_TITLE = 120;
const MAX_CELL_BYTES = 20_000;
const MAX_WAITING = 5;

function refuse(why: string): string {
  return `REJECTED (nothing committed): ${why}`;
}

function withNewline(text: string): string {
  return text.endsWith("\n") ? text : text + "\n";
}

function tableText(value: string): string {
  return oneLine(value, 200).replaceAll("|", "\\|");
}

function proposalMd(title: string, proposal: Proposal): string {
  const rows = summarizeProposal(proposal).map(
    (c) => `| ${c.id} | ${tableText(c.title)} | ${tableText(c.after.join(", "))} | ${tableText(c.outputs.join(", "))} |`,
  );
  return [`# ${title}`, "", "Final: yes", "", "| id | title | depends on | outputs |", "|---|---|---|---|", ...rows, ""].join("\n");
}

/** How many waves already on main still wait for the owner. */
function waitingCount(files: Record<string, string>, existingIds: string[]): number {
  const waves: Record<string, Record<string, string>> = {};
  for (const [path, text] of Object.entries(files)) {
    const [dir, wave, name] = path.split("/");
    if (dir !== PROPOSAL_DIR || !name) continue;
    (waves[wave] ??= {})[name] = text;
  }
  return Object.entries(waves).filter(([wave, inWave]) => {
    const ids = parseProposal(wave, inWave).cells.map((c) => c.id);
    return proposalStatus(ids, existingIds) === "proposed";
  }).length;
}

export async function proposePlan(
  api: GitHubApi,
  repo: string,
  opts: EngineOptions,
  args: { title: string; cells: ProposalCell[] },
): Promise<string> {
  const title = (args.title ?? "").trim();
  if (!title) return refuse("the title is empty");
  if (/[\r\n\u2028\u2029]/.test(title)) return refuse("the title must be a single line");
  if (title.length > MAX_TITLE) return refuse(`the title is longer than ${MAX_TITLE} characters`);

  if (!args.cells?.length) return refuse("invalid plan: proposal has no cells");
  const seen = new Set<string>();
  for (const c of args.cells) {
    // The id becomes a file name, so it is checked before it is used in any path.
    if (!ID_RE.test(c.id)) return refuse(`invalid plan: bad cell id ${JSON.stringify(c.id)}`);
    if (seen.has(c.id)) return refuse(`invalid plan: duplicate id ${c.id}`);
    seen.add(c.id);
    if (new TextEncoder().encode(c.yaml).length > MAX_CELL_BYTES) return refuse(`${c.id} is larger than ${MAX_CELL_BYTES} bytes`);
  }
  const cells = [...args.cells].sort((a, b) => Number(a.id.slice(2)) - Number(b.id.slice(2)));
  const wave = `chat-${cells[0].id.toLowerCase()}`;
  const dir = `${PROPOSAL_DIR}/${wave}`;

  const f = await freshSnapshot(api, repo, opts, 0);
  if (typeof f === "string") return refuse(f);
  if (f.blueprint === null) return refuse(NOT_INIT);

  const tree = api.proposalsTree ? await api.proposalsTree(repo, f.mainOid) : null;
  const files = tree?.files ?? {};
  if (tree?.waveShas[wave] !== undefined || Object.keys(files).some((p) => p.startsWith(`${dir}/`))) {
    return refuse(`${dir}/ already exists`);
  }
  const existingIds = Object.keys(f.cellFiles).map((n) => n.replace(/\.yaml$/, ""));
  if (waitingCount(files, existingIds) >= MAX_WAITING) {
    return refuse(`${MAX_WAITING} proposals are already waiting; the owner must publish or reject one first`);
  }

  const cellTexts: Record<string, string> = {};
  for (const c of cells) cellTexts[`${c.id}.yaml`] = withNewline(c.yaml);
  const md = proposalMd(title, parseProposal(wave, cellTexts));
  const written: Record<string, string> = { "PROPOSAL.md": md, ...cellTexts };

  const { errors } = validateProposal({ blueprint: f.blueprint, cellFiles: f.cellFiles, proposal: parseProposal(wave, written) });
  if (errors.length) return [refuse("invalid plan"), ...errors.slice(0, 8).map((e) => ` - ${e}`)].join("\n");

  const entries = Object.entries(written).map(([name, content]) => ({ path: `${dir}/${name}`, content }));
  const oid = await api.commitFiles(repo, f.mainOid, f.mainTreeOid, entries, `proposal: ${wave}: ${title}`);
  const r = await api.fastForward(repo, opts.mainBranch, oid);
  if (r !== "ok") return refuse(`${opts.mainBranch} moved or is protected (${r}). Retry once.`);
  return `OK proposed ${wave}: ${cells.map((c) => c.id).join(", ")}. The owner publishes or rejects it in the panel.`;
}
