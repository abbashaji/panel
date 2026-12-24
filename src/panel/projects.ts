// GET /panel/api/projects: the repositories that have the kit installed, and which version. Writes nothing.
import type { GitHubApi } from "../api.ts";
import { OWNER_GRANT } from "../auth.ts";
import { resolveRepo } from "../engine.ts";
import { createGitHubApi } from "../github.ts";
import { KIT_VERSION } from "../kit.ts";
import { listedRepos, reposInScope } from "../next_work.ts";
import { buildInfo } from "./build_info.ts";
import type { PanelEnv } from "./types.ts";

export interface Project {
  repo: string;
  installed: string;
  current: boolean;
  self: boolean;
}

export interface Projects {
  kit_version: string;
  projects: Project[];
  truncated: boolean;
}

const VERSION_FILE = ".github/blueprint-kit.version";
const MAX_PROJECT_REPOS = 30;
const AT_A_TIME = 5;

export async function listProjects(env: PanelEnv, api?: GitHubApi): Promise<Projects> {
  const kit = String(KIT_VERSION);
  const out: Projects = { kit_version: kit, projects: [], truncated: false };
  const client = api ?? (env.GITHUB_TOKEN ? createGitHubApi(env.GITHUB_TOKEN) : null);
  if (!client) return out;

  const resolve = (repo?: string) => resolveRepo(env, repo);
  const listed = await listedRepos(client, env, OWNER_GRANT);
  // reposInScope stops at its own, lower limit, so the listed repositories are added again under the same policy.
  const allowed = listed.flatMap((name) => {
    const r = resolve(name);
    return "repo" in r ? [r.repo] : [];
  });
  const unique = new Map<string, string>();
  for (const repo of [...reposInScope(env, OWNER_GRANT, resolve, listed), ...allowed]) {
    if (!unique.has(repo.toLowerCase())) unique.set(repo.toLowerCase(), repo);
  }
  const repos = [...unique.values()];
  out.truncated = repos.length > MAX_PROJECT_REPOS;

  const self = buildInfo(env).repo?.toLowerCase();
  const read = async (repo: string): Promise<Project | null> => {
    try {
      const files = await client.readFiles(repo, "main", [VERSION_FILE]);
      const installed = files[VERSION_FILE]?.trim();
      if (!installed) return null;
      return { repo, installed, current: installed === kit, self: repo.toLowerCase() === self };
    } catch {
      // Left out: the GitHub error text is never passed on.
      return null;
    }
  };
  const chosen = repos.slice(0, MAX_PROJECT_REPOS);
  for (let i = 0; i < chosen.length; i += AT_A_TIME) {
    const batch = await Promise.all(chosen.slice(i, i + AT_A_TIME).map(read));
    for (const p of batch) if (p) out.projects.push(p);
  }
  return out;
}
