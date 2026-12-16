// owner_wiring.ts
//
// Adapters from the GitHubApi to the injected clients of owner_actions.ts and gate_pending.ts (C-147).
// Nothing here takes, stores or logs a key.

import type { GitHubApi } from "../api.ts";
import { GATE_TAG, type GatePendingClient } from "../gate_pending.ts";
import type { OwnerActionsClient } from "../owner_actions.ts";

export function ownerClientOf(api: GitHubApi, repo: string, mainBranch: string): OwnerActionsClient {
  return {
    async readFile(path) {
      return (await api.readFiles(repo, mainBranch, [path]))[path] ?? null;
    },
    async listTree() {
      if (!api.listTree) throw new Error("listTree is not available");
      const t = await api.listTree(repo, mainBranch);
      return { head: t.head, entries: t.entries };
    },
    // One commit on top of parent, then a fast-forward without force: a main that moved makes it throw.
    async commitFiles(files, message, parent) {
      const tip = await api.branchTip(repo, mainBranch);
      if (!tip || tip.oid !== parent) throw new Error("main moved");
      const oid = await api.commitFiles(repo, parent, tip.treeOid, files.map((f) => ({ path: f.path, content: f.content })), message);
      if ((await api.fastForward(repo, mainBranch, oid)) !== "ok") throw new Error("main moved or is protected");
      return { sha: oid };
    },
  };
}

export function gateClientOf(api: GitHubApi, repo: string, mainBranch: string): GatePendingClient {
  return {
    async compareRefs(_base, _head, paths) {
      if (!api.refSha) throw new Error("refSha is not available");
      const [tag, main, cmp] = await Promise.all([
        api.refSha(repo, `tags/${GATE_TAG}`),
        api.branchTip(repo, mainBranch),
        api.compare(repo, GATE_TAG, mainBranch),
      ]);
      if (!tag || !main) throw new Error("the gate tag or main was not found");
      const touches = cmp.files.some((f) => paths.some((p) => (p.endsWith("/") ? f.startsWith(p) : f === p)));
      return { base_sha: tag, head_sha: main.oid, ahead_by: touches ? cmp.ahead : 0, files: cmp.files };
    },
    async moveTag(tag, sha) {
      if (!api.moveTag) return { ok: false, reason: "the GitHub client cannot move tags" };
      return api.moveTag(repo, tag, sha);
    },
  };
}
