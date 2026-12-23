// GET /panel/api/release-status: how far main and the gate tag are from what is deployed.
import type { CompareResult, GitHubApi } from "../api.ts";
import { resolveRepo } from "../engine.ts";
import { createGitHubApi } from "../github.ts";
import { buildInfo, type BuildInfo } from "./build_info.ts";
import type { PanelEnv } from "./types.ts";

export interface ReleaseStatus {
  build: BuildInfo;
  main: { ahead: number; commits_behind_deploy: number } | null;
  gate: { ahead: number; files_changed: boolean } | null;
}

// Files the gate runs: a change to one of them takes effect only when the gate tag moves.
const GATE_FILES = new Set([
  "src/plan.ts",
  "src/approvals.ts",
  "src/artifacts.ts",
  "src/genesis.ts",
  "src/plan_bundle.ts",
  "src/proposals.ts",
  "package.json",
]);

/** null on any failure: the GitHub error text is never passed on. */
async function tryCompare(api: GitHubApi, repo: string, base: string): Promise<CompareResult | null> {
  try {
    return await api.compare(repo, base, "main");
  } catch {
    return null;
  }
}

export async function releaseStatus(env: PanelEnv, api?: GitHubApi): Promise<ReleaseStatus> {
  const build = buildInfo(env);
  const out: ReleaseStatus = { build, main: null, gate: null };
  // No build repo must not fall back to the default repository.
  if (!build.repo) return out;
  const resolved = resolveRepo(env, build.repo);
  if ("error" in resolved) return out;
  const client = api ?? (env.GITHUB_TOKEN ? createGitHubApi(env.GITHUB_TOKEN) : null);
  if (!client) return out;
  const [main, gate] = await Promise.all([
    build.commit ? tryCompare(client, resolved.repo, build.commit) : null,
    tryCompare(client, resolved.repo, "gate"),
  ]);
  if (main) out.main = { ahead: main.ahead, commits_behind_deploy: main.behind };
  if (gate) out.gate = { ahead: gate.ahead, files_changed: gate.files.some((f) => f.startsWith("engine/") || GATE_FILES.has(f)) };
  return out;
}
