// owner_actions.ts
//
// Owner actions as a pure core (docs/v2/design-brief.md 4.3 and 4.7).
// The GitHub client is injected, so the Worker wires it later (C-147) and tests use a mock.
// Nothing here takes or stores a key: key checks belong to the routes.

import { parse as parseYaml } from "yaml";
import {
  APPROVALS_DIR,
  DEFAULT_APPROVERS,
  VERDICTS,
  blobSha,
  nextApprovalId,
  parseApproval,
  serialiseApproval,
} from "./approvals.ts";
import type { Approval, Verdict } from "./approvals.ts";
import { artifactKinds, kindOfPath, validateArtifact } from "./artifacts.ts";

export const CONFIG_PATH = "blueprint.yaml";

export interface TreeEntry {
  path: string;
  sha: string;
  type: "blob" | "tree";
}

/** The tree of main and the commit it belongs to. */
export interface MainTree {
  head: string;
  entries: TreeEntry[];
}

export interface OwnerActionsClient {
  /** Text of a file at main, or null when it does not exist. */
  readFile(path: string): Promise<string | null>;
  listTree(): Promise<MainTree>;
  /** One commit on main on top of parent. Throws when main is no longer at parent. */
  commitFiles(
    files: { path: string; content: string }[],
    message: string,
    parent: string,
  ): Promise<{ sha: string }>;
}

export interface ApproveRequest {
  target: string;
  blob: string;
  verdict: string;
  note?: string;
  by: string;
}

export type ApproveFailure =
  | "bad_request"
  | "bad_config"
  | "not_found"
  | "blob_mismatch"
  | "unregistered_kind"
  | "use_publish"
  | "invalid_artifact"
  | "not_approver"
  | "invalid_approval"
  | "commit_refused";

export type ApproveResult =
  | { ok: true; approval: Approval; path: string; commit: string }
  | { ok: false; code: ApproveFailure; message: string };

export interface ApproveOptions {
  now?: () => Date;
}

function stem(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1).replace(/[.](md|ya?ml)$/, "");
}

/** The approvers list of blueprint.yaml, else the single owner identity (OD-7). */
export function approversOf(config: unknown): string[] {
  const list =
    typeof config === "object" && config !== null ? (config as Record<string, unknown>).approvers : undefined;
  const names = Array.isArray(list)
    ? list.filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim())
    : [];
  return names.length ? names : [...DEFAULT_APPROVERS];
}

/**
 * Records one owner verdict on one exact version of an artifact at main.
 * Plan approval is not done here: it stays with the proposals publish.
 * The commit is made on top of the tree head that was read, so a concurrent change to main
 * makes the commit refuse (commit_refused) instead of writing a stale approval.
 */
export async function approveArtifact(
  client: OwnerActionsClient,
  request: ApproveRequest,
  options: ApproveOptions = {},
): Promise<ApproveResult> {
  const fail = (code: ApproveFailure, message: string): ApproveResult => ({ ok: false, code, message });
  const target = String(request.target ?? "").trim();
  const by = String(request.by ?? "").trim();
  const verdict = String(request.verdict ?? "");
  if (!target || target.startsWith("/") || target.split("/").includes("..") || target.startsWith(APPROVALS_DIR)) {
    return fail("bad_request", "target must be the path of an artifact in the repository");
  }
  if (!/^[0-9a-f]{40}$/.test(String(request.blob ?? ""))) return fail("bad_request", "blob must be a 40 character sha");
  if (!VERDICTS.includes(verdict as Verdict)) return fail("bad_request", "verdict must be approve, reject or change");
  if (!by) return fail("bad_request", "by is required");

  const tree = await client.listTree();
  const configSource = await client.readFile(CONFIG_PATH);
  let config: unknown = {};
  if (configSource !== null) {
    try {
      config = parseYaml(configSource) ?? {};
    } catch {
      return fail("bad_config", `${CONFIG_PATH} is not valid YAML`);
    }
  }
  const { kinds, errors } = artifactKinds(config);
  if (errors.length) return fail("bad_config", errors.join("; "));

  const content = await client.readFile(target);
  if (content === null) return fail("not_found", `${target} does not exist at main`);
  const current = await blobSha(content);
  if (current !== request.blob) {
    return fail("blob_mismatch", `${target} changed: main has ${current}, the request names ${request.blob}`);
  }
  const kind = kindOfPath(target, kinds);
  if (!kind) return fail("unregistered_kind", `${target} is not in the folder of a registered artifact kind`);
  if (kind.name === "plan" || kind.onApprove) {
    return fail("use_publish", `${kind.name} approval has a side effect and is done by publishing, not here`);
  }
  const blobs = tree.entries.filter((e) => e.type === "blob");
  const ids = blobs.filter((e) => kindOfPath(e.path, kinds)).map((e) => stem(e.path));
  const problems = validateArtifact(target, content, kinds, ids).errors;
  if (problems.length) return fail("invalid_artifact", problems.join("; "));
  if (!approversOf(config).includes(by)) return fail("not_approver", `${by} is not an approver`);

  const id = nextApprovalId(blobs.filter((e) => e.path.startsWith(APPROVALS_DIR)).map((e) => e.path));
  const approval: Approval = {
    id,
    target,
    blob: current,
    kind: kind.name,
    verdict: verdict as Verdict,
    by,
    at: (options.now?.() ?? new Date()).toISOString(),
    note: String(request.note ?? "").trim(),
  };
  const text = serialiseApproval(approval);
  if (!parseApproval(text).approval) return fail("invalid_approval", "the approval record does not validate");
  const path = `${APPROVALS_DIR}${id}.yaml`;
  try {
    const { sha } = await client.commitFiles([{ path, content: text }], `approval ${id}: ${verdict} ${target}`, tree.head);
    return { ok: true, approval, path, commit: sha };
  } catch (e) {
    return fail("commit_refused", `the commit was refused: ${String((e as Error).message ?? e)}`);
  }
}
