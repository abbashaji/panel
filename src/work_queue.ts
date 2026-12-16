// work_queue.ts: the pure core of next_work (design brief 4.4 and 4.11). Not wired yet.
// Input: the state of every repo the teammate may work on, and her grant. Output: one item or none.
import { canWork, type Grant } from "./auth.ts";
import type { Cell, State } from "./plan.ts";

export type WorkKind = "genesis" | "plan" | "build";
/** Order of return. Only build items are produced today. */
export const KIND_ORDER: readonly WorkKind[] = ["genesis", "plan", "build"];

export type RepoState = {
  repo: string;
  state: State;
  cells: Record<string, Cell>;
  /** item id -> name of the person holding its branch */
  claims?: Record<string, string>;
  /** item id -> name of the person it is reserved for */
  reserved?: Record<string, string>;
};

export type WorkItem = { kind: WorkKind; repo: string; id: string; priority: number; resume: boolean };
type Candidate = WorkItem & { urgent: boolean };

const text = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Kind, then urgent reclaim, then higher priority, then repo and id. Input order never matters. */
function compare(a: Candidate, b: Candidate): number {
  return (
    KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
    Number(b.urgent) - Number(a.urgent) ||
    b.priority - a.priority ||
    text(a.repo.toLowerCase(), b.repo.toLowerCase()) ||
    text(a.id, b.id)
  );
}

function candidate(r: RepoState, id: string, resume: boolean, urgent: boolean): Candidate {
  const p = r.cells[id]?.priority;
  return { kind: "build", repo: r.repo, id, priority: Number.isInteger(p) ? (p as number) : 0, resume, urgent };
}

function strip({ urgent: _urgent, ...item }: Candidate): WorkItem {
  return item;
}

export function nextWork(repos: readonly RepoState[], grant: Grant): WorkItem | null {
  const inScope = repos.filter((r) => canWork(grant, r.repo));
  const me = grant.name;

  // One active claim per person: a live or reclaimable claim of hers is resumed before anything new.
  // Cells waiting on a human, a split or a blocker are not active, so they do not hold her back.
  const mine: Candidate[] = [];
  for (const r of inScope) {
    const active = [...r.state.locked.map((e) => e.id), ...r.state.ready.filter((e) => e.reclaim).map((e) => e.id)];
    for (const id of active) if (r.claims?.[id] === me) mine.push(candidate(r, id, true, false));
  }
  if (mine.length) return strip(mine.sort(compare)[0]);

  // Each repo offers the first entry she may take, in the hand-out order computeState already chose.
  const heads: Candidate[] = [];
  for (const r of inScope) {
    const head = r.state.ready.find((e) => {
      const holder = r.reserved?.[e.id];
      return !holder || holder === me;
    });
    if (head) heads.push(candidate(r, head.id, false, head.reclaim && (head.critical || head.released)));
  }
  return heads.length ? strip(heads.sort(compare)[0]) : null;
}
