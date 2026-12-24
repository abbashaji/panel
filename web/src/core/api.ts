import { buildMockState, bumpMockVersion, mockClearFeedback, mockRelease, mockReserve, mockUnreserve, mockVersion } from "./mock";
import type { PanelState, PanelStatus, ProposalView, ReserveResult, StewardReleaseBody, StewardReleaseResult } from "./types";

// Typed client for the Worker. Same origin, cookie auth (bp_panel), no CORS. See docs/panel-contracts.md section 3.

export class ApiError extends Error {
  readonly status: number;
  /** seconds to wait, when the Worker's JSON body has retry_after (a GitHub rate limit) */
  readonly retryAfter?: number;
  constructor(status: number, message: string, retryAfter?: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    if (retryAfter !== undefined) this.retryAfter = retryAfter;
  }
}

let mock = import.meta.env.VITE_MOCK === "1";

/** True while the built-in sample data is used instead of the Worker. */
export function isMock(): boolean {
  return mock;
}

export function setMockMode(on: boolean): void {
  mock = on;
}

const BASE = "/panel/api";

/** Seconds from a JSON error body {retry_after: n}; undefined when the body has none. */
function parseRetryAfter(text: string): number | undefined {
  try {
    const n = (JSON.parse(text) as { retry_after?: unknown } | null)?.retry_after;
    return typeof n === "number" && Number.isFinite(n) && n >= 0 ? Math.ceil(n) : undefined;
  } catch {
    return undefined;
  }
}

async function call(path: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(BASE + path, { credentials: "same-origin", ...init });
  if (!res.ok) {
    let msg = res.statusText;
    let retryAfter: number | undefined;
    try {
      const text = await res.text();
      msg = text.slice(0, 200) || msg;
      retryAfter = parseRetryAfter(text);
    } catch {
      /* ignore */
    }
    throw new ApiError(res.status, msg, retryAfter);
  }
  return res;
}

const post = (path: string, body: unknown) =>
  call(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/** The cell as the Worker reports it right after an action. */
export interface ActionCell {
  id: string;
  status: PanelStatus;
  resumable: boolean;
}

/** Parsed answer of release / clear-feedback: text for toasts (max 200 chars) and, from a newer Worker, the new cell state. */
export interface ActionResult {
  text: string;
  cell?: ActionCell;
}

/** Reads the cell object of an answer; undefined for an older Worker that sends none or a malformed one. */
function parseCell(v: unknown): ActionCell | undefined {
  if (typeof v !== "object" || v === null) return undefined;
  const c = v as { id?: unknown; status?: unknown; resumable?: unknown };
  if (typeof c.id !== "string" || typeof c.status !== "string") return undefined;
  return { id: c.id, status: c.status as PanelStatus, resumable: c.resumable === true };
}

/** Answer of an action: plain text, or JSON with result / detail / message and optionally cell. */
async function actionResult(res: Response): Promise<ActionResult> {
  const raw = await res.text();
  try {
    const j = JSON.parse(raw) as { result?: unknown; detail?: unknown; message?: unknown; cell?: unknown };
    if (typeof j === "object" && j !== null) {
      const v = j.result ?? j.detail ?? j.message;
      const cell = parseCell(j.cell);
      return { text: typeof v === "string" ? v.slice(0, 200) : "", ...(cell ? { cell } : {}) };
    }
  } catch {
    /* plain text */
  }
  return { text: raw.slice(0, 200) };
}

/** In dev, a network failure (no Worker running) switches to the mock data instead of showing an error. */
function fallBackToMock(e: unknown): boolean {
  if (import.meta.env.DEV && e instanceof TypeError) {
    mock = true;
    return true;
  }
  return false;
}

export async function login(password: string): Promise<void> {
  if (mock) return;
  await post("/login", { password });
}

const PROPOSAL_STATUSES = ["proposed", "published", "partial"] as const;

function strings(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

/**
 * Reads the optional `proposals` array of the state (snake_case on the wire). Absent or malformed means empty.
 * An entry without a wave, a tree_sha or a known status is dropped (never guessed, so Publish cannot act on it); so is a cell without an id.
 */
export function parseProposals(v: unknown): ProposalView[] {
  if (!Array.isArray(v)) return [];
  const out: ProposalView[] = [];
  for (const item of v) {
    if (typeof item !== "object" || item === null) continue;
    const p = item as Record<string, unknown>;
    const status = PROPOSAL_STATUSES.find((s) => s === p.status);
    if (typeof p.wave !== "string" || p.wave === "" || typeof p.tree_sha !== "string" || p.tree_sha === "" || !status) continue;
    const cells: ProposalView["cells"] = [];
    for (const c of Array.isArray(p.cells) ? p.cells : []) {
      if (typeof c !== "object" || c === null) continue;
      const r = c as Record<string, unknown>;
      if (typeof r.id !== "string" || r.id === "") continue;
      cells.push({
        id: r.id,
        title: typeof r.title === "string" ? r.title : "",
        after: strings(r.after),
        outputs: strings(r.outputs),
        allowedPaths: strings(r.allowed_paths),
        commands: strings(r.commands),
      });
    }
    out.push({
      wave: p.wave,
      title: typeof p.title === "string" ? p.title : p.wave,
      final: p.final === true,
      status,
      treeSha: p.tree_sha,
      cells,
    });
  }
  return out;
}

export async function getState(repo: string): Promise<PanelState> {
  if (!mock) {
    try {
      const res = await call(`/state?repo=${encodeURIComponent(repo)}`);
      const raw = (await res.json()) as (Omit<PanelState, "proposals"> & { proposals?: unknown }) | null;
      if (typeof raw !== "object" || raw === null) return raw as unknown as PanelState;
      const { proposals, ...rest } = raw;
      const parsed = parseProposals(proposals);
      return parsed.length > 0 ? { ...rest, proposals: parsed } : rest;
    } catch (e) {
      if (!fallBackToMock(e)) throw e;
    }
  }
  return { ...buildMockState(), repo };
}

export async function reserve(repo: string, cellId: string, who: string): Promise<ReserveResult & { cell?: ActionCell }> {
  if (mock) {
    const r = await mockReserve(cellId, who);
    bumpMockVersion();
    return r;
  }
  const res = await post("/reserve", { repo, cell_id: cellId, who });
  const raw = (await res.json()) as ReserveResult & { cell?: unknown };
  const cell = parseCell(raw.cell);
  const { cell: _ignored, ...rest } = raw;
  void _ignored;
  return { ...(rest as ReserveResult), ...(cell ? { cell } : {}) };
}

/** Reservation lifetime on the Worker (C-099). */
export const RESERVATION_TTL_S = 180;

/** Whole seconds left of a reservation made at `reservedAt` (ISO); 0 once it ran out; null when the time is unknown. */
export function reservationSecondsLeft(reservedAt: string | null | undefined, now: number = Date.now()): number | null {
  if (!reservedAt) return null;
  const at = Date.parse(reservedAt);
  if (Number.isNaN(at)) return null;
  return Math.max(0, Math.ceil((at + RESERVATION_TTL_S * 1000 - now) / 1000));
}

/** m:ss for a number of seconds. */
export function formatLeft(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Answer of POST /unreserve. */
export interface UnreserveResult {
  ok: boolean;
  result: string;
  cell?: ActionCell;
}

/** Cancels a reservation with the panel cookie only (no admin key). result is 'UNRESERVED <cell>' or 'NOT_RESERVED <cell>'. */
export async function unreserve(repo: string, cellId: string): Promise<UnreserveResult> {
  if (mock) {
    const r = mockUnreserve(cellId);
    bumpMockVersion();
    return r;
  }
  const res = await post("/unreserve", { repo, cell_id: cellId });
  const raw = (await res.json()) as { ok?: unknown; result?: unknown; cell?: unknown } | null;
  const cell = parseCell(raw?.cell);
  return {
    ok: raw?.ok === true,
    result: typeof raw?.result === "string" ? raw.result.slice(0, 200) : "",
    ...(cell ? { cell } : {}),
  };
}

/** Admin action: `adminKey` is typed by the user per action; never store it. */
export async function release(repo: string, cellId: string, adminKey: string): Promise<ActionResult> {
  if (mock) {
    const text = await mockRelease(cellId);
    bumpMockVersion();
    return { text };
  }
  return actionResult(await post("/release", { repo, cell_id: cellId, admin_key: adminKey }));
}

export async function clearFeedback(repo: string, cellId: string, adminKey: string): Promise<ActionResult> {
  if (mock) {
    const text = await mockClearFeedback(cellId);
    bumpMockVersion();
    return { text };
  }
  return actionResult(await post("/clear-feedback", { repo, cell_id: cellId, admin_key: adminKey }));
}

/** Admin action: releases the Steward lease. `adminKey` is typed by the user per action; never store it. 403 gives ApiError status 403. */
export async function stewardRelease(repo: string, adminKey: string): Promise<StewardReleaseResult> {
  if (mock) {
    return {
      ok: true,
      result: "Steward released (sample).",
      steward: { status: "released", holder: null, minutesLeft: null, expiredMinutesAgo: null, problems: 0 },
    };
  }
  const body: StewardReleaseBody = { repo, admin_key: adminKey };
  const res = await post("/steward-release", body);
  return (await res.json()) as StewardReleaseResult;
}

/** Admin action: publishes a proposed wave. `adminKey` is typed by the user per action; never store it. 403 gives ApiError status 403. Resolves to the text for a toast. */
export async function publishProposal(repo: string, wave: string, treeSha: string, adminKey: string): Promise<string> {
  if (mock) return `OK mock: published ${wave} (sample)`;
  const res = await post("/proposals/publish", { repo, wave, tree_sha: treeSha, admin_key: adminKey });
  return (await actionResult(res)).text;
}

/** The `error` string of a JSON error body, or the text itself; max 200 chars. */
function shortError(text: string): string {
  try {
    const e = (JSON.parse(text) as { error?: unknown } | null)?.error;
    if (typeof e === "string" && e) return e.slice(0, 200);
  } catch {
    /* plain text */
  }
  return text.slice(0, 200);
}

/** Admin action: rejects a proposed wave. `adminKey` is typed by the user per action; never store it. Failures are an ApiError with the server's short error. */
export async function rejectProposal(repo: string, wave: string, treeSha: string, adminKey: string): Promise<void> {
  if (mock) return;
  try {
    await post("/proposals/reject", { repo, wave, tree_sha: treeSha, admin_key: adminKey });
  } catch (e) {
    if (e instanceof ApiError) throw new ApiError(e.status, shortError(e.message), e.retryAfter);
    throw e;
  }
}

/** Answer of POST /steward-code: a short-lived one-time code for the steward link. */
export interface StewardCodeResult {
  ok: boolean;
  code: string;
  expires_in: number;
}

/** Asks the Worker for a steward launch code. `adminKey` goes only in the request body. 403 gives ApiError status 403. */
export async function stewardCode(repo: string, adminKey: string): Promise<StewardCodeResult> {
  if (mock) return { ok: true, code: "mockstewardcode0123456789", expires_in: 300 };
  const res = await post("/steward-code", { repo, admin_key: adminKey });
  return (await res.json()) as StewardCodeResult;
}

/** Change counter of the repo's hub (GET /version). null when there is no hub (v null), 404 or any error: the caller then keeps polling. */
export async function getVersion(repo: string): Promise<{ v: number; at: string } | null> {
  if (mock) return mockVersion();
  try {
    const res = await call(`/version?repo=${encodeURIComponent(repo)}`);
    const j = (await res.json()) as { v?: unknown; at?: unknown } | null;
    if (!j || typeof j.v !== "number") return null;
    return { v: j.v, at: typeof j.at === "string" ? j.at : "" };
  } catch {
    return null;
  }
}
