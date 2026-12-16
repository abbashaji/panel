// project_block.ts: the PROJECT block of every claim or resume reply (docs/v2/design-brief.md 4.6).
// Computed from main on each claim; nothing is stored. Never throws: a block that cannot be read is an empty one.

import type { GitHubApi } from "./api.ts";
import { mergedOf, type EngineOptions } from "./common.ts";
import { MAX_MERGES, buildProjectBlock, parseContextConfig, type ContextConfig, type ProjectState } from "./context.ts";
import { ownerViewOf } from "./panel/owner_view.ts";
import { BRANCH_RE, SUBJECT_RE, loadCells, waves as waveGroups } from "./plan.ts";
import { isFeedback } from "./trailers.ts";

const FIRST_LINE = /^(?:CLAIMED|RESUME) .*/;
const TEXT_MAX = 200;

async function projectStateOf(api: GitHubApi, repo: string, opts: EngineOptions): Promise<{ config: ContextConfig; state: ProjectState }> {
  const snap = await api.snapshot(repo, opts.mainBranch, opts.historyPages);
  const config = parseContextConfig(snap.blueprint);
  const state: ProjectState = {};
  if (config.context.length) state.files = await api.readFiles(repo, opts.mainBranch, config.context);

  const merged = mergedOf(snap);
  state.merges = snap.subjects.filter((s) => SUBJECT_RE.test(s)).slice(0, MAX_MERGES);
  const { cells } = loadCells(snap.cellFiles);
  state.waves = Object.entries(waveGroups(cells)).map(([n, ids]) => ({ wave: `wave ${n}`, merged: ids.filter((id) => merged.has(id)).length, total: ids.length }));
  state.feedback = Object.entries(snap.branches).flatMap(([name, b]) => {
    const m = BRANCH_RE.exec(name);
    return m && isFeedback(b.message) ? [{ id: m[1], text: b.message.split("\n")[0].slice(0, TEXT_MAX) }] : [];
  });

  // Decisions in force, proposals and plans awaiting approval: the same computation as the owner's inbox.
  const view = await ownerViewOf(api, repo, opts.mainBranch, snap.blueprint, {});
  state.decisions = view.status?.decisions_in_force ?? [];
  const artifacts = view.inbox?.artifacts ?? {};
  const entry = (a: { path: string; title?: string }) => (a.title ? { path: a.path, title: a.title } : { path: a.path });
  state.plansAwaiting = (artifacts.plan ?? []).map(entry);
  state.proposals = Object.entries(artifacts)
    .filter(([kind]) => kind !== "plan")
    .flatMap(([, list]) => list.map(entry));
  return { config, state };
}

export async function projectBlockOf(api: GitHubApi, repo: string, opts: EngineOptions): Promise<string> {
  try {
    const { config, state } = await projectStateOf(api, repo, opts);
    return buildProjectBlock(config, state);
  } catch {
    return buildProjectBlock(parseContextConfig(null), {});
  }
}

/** A CLAIMED or RESUME reply keeps its first line; the PROJECT block follows it, then the cell and the rules. Any other reply is unchanged. */
export async function withProject(api: GitHubApi, repo: string, opts: EngineOptions, reply: string): Promise<string> {
  const m = FIRST_LINE.exec(reply);
  if (!m) return reply;
  const block = await projectBlockOf(api, repo, opts);
  return `${reply.slice(0, m[0].length)}

${block}${reply.slice(m[0].length)}`;
}
