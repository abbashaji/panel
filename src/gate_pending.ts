// gate_pending.ts
//
// Pending gate changes (docs/v2/phase0-report.md, follow-ups for wave B).
// The workflows check the engine out from the git tag `gate`; engine/, src/plan.ts, package.json and
// package-lock.json can change on main without reaching the gate until the owner moves the tag.
// The GitHub client is injected. Nothing here takes or stores a key, and nothing assumes the
// token may move tags: when the client refuses, the owner gets the two git commands instead.

export const GATE_TAG = "gate";
export const MAIN_REF = "main";
export const GATE_PATHS = ["engine/", "src/plan.ts", "package.json", "package-lock.json"];

export function isGatePath(path: string): boolean {
  return GATE_PATHS.some((g) => (g.endsWith("/") ? path.startsWith(g) : path === g));
}

export interface RefComparison {
  base_sha: string;
  head_sha: string;
  /** Commits in base..head; the client counts only those that touch the given paths. */
  ahead_by: number;
  files: string[];
}

export interface GatePendingClient {
  compareRefs(base: string, head: string, paths: string[]): Promise<RefComparison>;
  /** Forced move of a tag. Answers ok false (or throws) when the token may not do it. */
  moveTag(tag: string, sha: string): Promise<{ ok: boolean; reason?: string }>;
}

export interface GatePending {
  tag_sha: string;
  main_sha: string;
  changed_files: string[];
  ahead: number;
  pending: boolean;
}

export type PromoteFailure = "bad_request" | "nothing_pending" | "main_moved" | "refused";

export type PromoteResult =
  | { ok: true; tag: string; sha: string }
  | { ok: false; code: PromoteFailure; message: string; main_sha?: string; instructions?: string[] };

/** The two commands of docs/v2/phase0-report.md, for the owner to run when the token cannot. */
export function promoteCommands(sha: string): string[] {
  return [`git tag -f ${GATE_TAG} ${sha}`, `git push -f origin ${GATE_TAG}`];
}

export async function gatePending(client: GatePendingClient): Promise<GatePending> {
  const cmp = await client.compareRefs(GATE_TAG, MAIN_REF, GATE_PATHS);
  const changed = [...new Set(cmp.files.filter(isGatePath))].sort();
  return {
    tag_sha: cmp.base_sha,
    main_sha: cmp.head_sha,
    changed_files: changed,
    ahead: changed.length ? cmp.ahead_by : 0,
    pending: changed.length > 0,
  };
}

/**
 * Moves the tag to main_sha only if main_sha is still the sha that was compared, the same way
 * tree_sha pins a proposal: the owner promotes what was reviewed, not whatever main became.
 */
export async function promoteGate(client: GatePendingClient, main_sha: string): Promise<PromoteResult> {
  const fail = (code: PromoteFailure, message: string, extra: object = {}): PromoteResult => ({
    ok: false,
    code,
    message,
    ...extra,
  });
  if (!/^[0-9a-f]{40}$/.test(String(main_sha ?? ""))) return fail("bad_request", "main_sha must be a 40 character sha");
  const state = await gatePending(client);
  if (!state.pending) return fail("nothing_pending", "the gate tag already has every gate file of main");
  if (state.main_sha !== main_sha) {
    return fail("main_moved", "main changed since it was reviewed; review the new changes first", {
      main_sha: state.main_sha,
    });
  }
  let reason = "the token may not move tags";
  try {
    const moved = await client.moveTag(GATE_TAG, main_sha);
    if (moved.ok) return { ok: true, tag: GATE_TAG, sha: main_sha };
    if (moved.reason) reason = moved.reason;
  } catch (e) {
    reason = String((e as Error).message ?? e);
  }
  return fail("refused", `the tag was not moved (${reason}); run these commands`, {
    instructions: promoteCommands(main_sha),
  });
}
