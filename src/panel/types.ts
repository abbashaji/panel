// Shared types for the Blueprint Panel. Source of truth: docs/panel-contracts.md (section 3.2).
// The Worker (src/panel/*) and the SPA (web/src/*) both import from this file.
import type { Env } from "../tools.ts";
import type { StatusView } from "../status_view.ts";

export type PanelStatus =
  | "expired"
  | "done"
  | "running"
  | "ready"
  | "waiting"
  | "needs_human"
  | "needs_split";

export type CellType = "normal" | "skeleton" | "integration";

/** implementation = the provider must be MERGED first; contract = start now against a mock. */
export type DependKind = "implementation" | "contract";

export interface PanelDepend {
  id: string;
  kind: DependKind;
}

export interface PanelCell {
  id: string;
  title: string;
  type: CellType;
  priority: number;
  status: PanelStatus;
  /** direct dependents >= bottleneck_threshold, or chain >= 3, or transitive >= 5 (see computeState) */
  critical: boolean;
  wave: number;
  depends: PanelDepend[];
  blockedBy: string[];
  directDependents: number;
  /** number of transitive dependents of this cell (used for the bottleneck rank) */
  transitiveDependents: number;
  sha: {
    /** newest commit with subject claim(<id>): / takeover(<id>): / adopt(<id>):, 7 chars, null if none */
    lock: string | null;
    /** branch tip, 7 chars, null if there is no branch */
    tip: string | null;
    /** the snapshot has no main commit sha, so this is null until github.ts is extended (see Open points) */
    merged: string | null;
  };
  /** null unless the cell has a branch with a lease (running or expired) */
  lease: {
    minutesLeft: number;
    /** set when the lease is expired */
    expiredMinutesAgo: number | null;
    ci: boolean;
  } | null;
  attempts: number;
  maxAttempts: number;
  lastCommit: { subject: string; next: string | null; at: string } | null;
  /** display name that reserved the cell (KV reserve:<repo>:<cell>), or null */
  reservedBy: string | null;
  /** ISO time the reservation was made (same KV value); null exactly when reservedBy is null */
  reservedAt: string | null;
  pr: { number: number; state: "open" | "merged" | "closed" } | null;
  allowedPaths: string[];
  provides: string[];
  inputs: string[];
  /** true for a ready or expired cell whose branch tip is a release/handoff commit, and for a branch whose lease expired */
  resumable?: boolean;
  /** sorted ids of the cells that replace this one; set only when it never merged. It stays 'waiting' and is left out of counts. */
  supersededBy?: string[];
  /** number of heal commits (subject 'heal(<id>): <kind>' plus trailer 'heal: <kind>') on the cell branch; set only when > 0 */
  heals?: number;
  /** set (true) only for a running cell whose branch tip is a heal note idle STALLED_MINUTES or more: the chat stopped after a note. Omitted otherwise. */
  stalled?: boolean;
}

export interface PanelCounts {
  done: number;
  running: number;
  ready: number;
  waiting: number;
  expired: number;
  needs_human: number;
  needs_split: number;
}

export type PanelStewardStatus = "none" | "active" | "expired" | "released";

/** The Steward role (lease branch steward/lease), see src/steward.ts stewardStatus. */
export interface PanelSteward {
  status: PanelStewardStatus;
  holder: string | null;
  /** set while active */
  minutesLeft: number | null;
  /** set when expired */
  expiredMinutesAgo: number | null;
  /** number of needs_human + needs_split cells */
  problems: number;
}

export type PanelProposalStatus = "proposed" | "published" | "partial";

/** One proposed cell as the publish dialog shows it before the owner is asked for the key (docs/v2/proposals.md, State field). */
export interface PanelProposalCell {
  id: string;
  title: string;
  after: string[];
  outputs: string[];
  allowed_paths: string[];
  commands: string[];
}

export interface PanelProposal {
  /** slug of the directory proposals/<wave> */
  wave: string;
  title: string;
  final: boolean;
  /** computed from git, never stored: none / all / some of the cell ids exist in cells/ on main */
  status: PanelProposalStatus;
  /** git tree sha of proposals/<wave> on main */
  tree_sha: string;
  cells: PanelProposalCell[];
}

export interface PanelState {
  /** owner/name */
  repo: string;
  project: string;
  /** 7 chars */
  mainSha: string;
  /** ISO timestamp */
  generatedAt: string;
  counts: PanelCounts;
  cells: PanelCell[];
  /** not-done cell with the most transitive dependents; null when nothing is blocked */
  bottleneck: { id: string; blocks: number } | null;
  /** optional so older fixtures and an older Worker still compile; the UI treats a missing steward as "none" */
  steward?: PanelSteward;
  /** self-heal events across all cell branches, newest first, at most 20, note cut to 160 chars; set only when there are any */
  healLog?: { cell: string; kind: string; at: string; note: string }[];
  /** set only when GitHub could not be read and this is an earlier state (at most 10 minutes old); since = ISO time of that state */
  stale?: { reason: string; since: string };
  /** proposals/<wave> on main, sorted by wave (docs/v2/proposals.md); absent when there are none or they could not be read */
  proposals?: PanelProposal[];
  /** what waits for the owner: proposed artifacts by kind, decisions in force, pending gate changes (docs/v2/api-wave-b.md); absent when there is nothing */
  inbox?: PanelInbox;
  /** the computed status view (src/status_view.ts); absent when it could not be computed */
  status?: StatusView;
  /** one row per plan id (src/panel/plan_rows.ts); absent when there are none. Plans are not cells and are not counted. */
  plans?: PanelPlanRow[];
}

export type PanelPlanState = "due" | "writing" | "needs_you" | "waiting" | "sent_back" | "building" | "done";

export interface PanelPlanRow {
  /** W-NNN */
  id: string;
  intent: string;
  state: PanelPlanState;
  continues?: boolean;
  /** ids of the planned cells */
  cells: string[];
  /** planned cells that are merged, or replaced by merged cells */
  merged: number;
  /** the owner's note (sent_back) */
  note?: string;
  /** the planner's question (needs_you) */
  question?: string;
}

export interface PanelInboxArtifact {
  path: string;
  /** git blob sha of the version on main: the owner approves exactly this version */
  blob: string;
  id: string;
  title?: string;
  /** proposed plans only; absent when this blob cannot be read in full, and then it cannot be approved */
  plan?: PanelPlan;
  /** set when the newest approver verdict on this blob is reject or change: it no longer waits for approval */
  sentBack?: { verdict: "reject" | "change"; note: string };
}

export interface PanelPlanCell {
  id: string;
  title: string;
  dependencies: string[];
  allowed_paths: string[];
  commands: string[];
}

export interface PanelPlan {
  intent: string;
  continues: boolean;
  cells: PanelPlanCell[];
}

export interface PanelPlanDue {
  intent: string;
  reason: "no_plan" | "rejected" | "next_wave";
  /** the plan whose wave is complete (next_wave only) */
  after?: string;
  /** the W id next_work would claim; first entry only */
  plan?: string;
}

export interface PanelGenesisDue {
  intentId: string;
  /** the owner's note on the rejected intent, when there is one */
  rejectNote?: string;
}

export interface PanelInbox {
  /** set when the repo has no cells and no live intent: the owner starts genesis (src/genesis_due.ts) */
  genesis_due?: PanelGenesisDue;
  plan_due?: PanelPlanDue[];
  /** artifacts with no accepting approval, by kind name; kinds without any are left out */
  artifacts?: Record<string, PanelInboxArtifact[]>;
  decisions_in_force?: { id: string; rule: string }[];
  /** gate files changed on main since the gate tag; absent when nothing is pending */
  pending_gate?: { tag_sha: string; main_sha: string; changed_files: string[]; ahead: number };
}

export interface ReserveResult {
  status: "reserved" | "not_ready" | "taken";
  detail: string;
}

/** Body of POST /panel/api/login */
export interface LoginBody {
  password: string;
}

/** Body of POST /panel/api/reserve */
export interface ReserveBody {
  repo: string;
  cell_id: string;
  who: string;
}

/** Body of POST /panel/api/release and /panel/api/clear-feedback */
export interface AdminActionBody {
  repo: string;
  cell_id: string;
  admin_key: string;
}

/** Body of POST /panel/api/steward-release */
export interface StewardReleaseBody {
  repo: string;
  admin_key: string;
}

/** Answer of POST /panel/api/steward-release */
export interface StewardReleaseResult {
  ok: boolean;
  result: string;
  steward: PanelSteward;
}

export interface PanelEnv extends Env {
  /** secret: password for POST /panel/api/login (new secret) */
  PANEL_TOKEN?: string;
  /** secret: owner key for release / clear-feedback (existing secret) */
  ADMIN_TOKEN?: string;
  /** Workers Static Assets binding for web/dist */
  ASSETS?: Fetcher;
  /** Durable Object namespace of the change hub (src/panel/hub.ts); missing = the panel polls without it */
  PANEL_HUB?: DurableObjectNamespace;
  /** secret: HMAC secret for the GitHub webhook */
  GITHUB_WEBHOOK_SECRET?: string;
}

/** POST /panel/api/steward-code: mints a one-time Steward start code (admin key required). */
export interface StewardCodeBody {
  repo: string;
  admin_key: string;
}
export interface StewardCodeResult {
  ok: true;
  code: string;
  expires_in: number;
}
