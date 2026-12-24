import { useEffect, useState } from "react";
import { formatLeft, reservationSecondsLeft, unreserve } from "../core/api";
import { StatusIcon } from "../core/Icon";
import { STATUS_META, STATUS_ORDER, displayMeta, isResumable } from "../core/status";
import { usePanel } from "../core/store";
import type { PanelCell, PanelState } from "../core/types";
import type { AdminAction } from "./ReleaseDialog";
import { ago, Field, LeaseBar, StatusChip } from "./parts";

const REPO_OK = /^[\w.-]+\/[\w.-]+$/;
const HEAL_BUDGET = 3;
const DASH = "\u2014";
const HELP =
  "Click selects. Double-click opens details. Release writes one empty commit so any chat can adopt the cell at once.";

const STEWARD_HELP =
  "The Steward chat solves this. If no Steward is running, start one from the header.";

const base =
  "flex h-11 w-full cursor-pointer items-center justify-center rounded-[10px] border text-[13.5px] no-underline disabled:cursor-default disabled:opacity-40";
const primary = `${base} border-[var(--accent)] bg-[var(--accent)] font-bold text-[var(--on-accent)]`;
const danger = `${base} border-[var(--danger)] bg-[var(--danger)] font-semibold text-[var(--on-danger)]`;
const secondary = `${base} border-[var(--button-border)] bg-[var(--surface-2)] font-semibold text-[var(--text)]`;

/** Short summary shown when more than one cell is selected. */
export function MultiSummary({ cells }: { cells: PanelCell[] }) {
  return (
    <div data-testid="multi-summary">
      <h2 className="m-0 mb-3 text-[18px] font-bold text-[var(--text)]">{cells.length} cells selected</h2>
      <ul className="m-0 mb-3 flex list-none flex-col gap-1.5 p-0 text-[12.5px] font-medium text-[var(--text-row)]">
        {STATUS_ORDER.map((s) => {
          const n = cells.filter((c) => c.status === s).length;
          return n ? (
            <li key={s} className="flex items-center gap-2">
              <StatusIcon status={s} size={12} />
              <span>
                {STATUS_META[s].label}: {n}
              </span>
            </li>
          ) : null;
        })}
      </ul>
      <p className="m-0 font-mono text-[11.5px] text-[var(--muted-2)]">{cells.map((c) => c.id).join(", ")}</p>
      <p className="mb-0 mt-3 text-[11.5px] font-medium leading-[1.5] text-[var(--muted-3)]">
        Select a single cell for details and actions. Esc clears the selection.
      </p>
    </div>
  );
}

export function CellDetails({
  cell,
  repo,
  onAdmin,
  healLog,
}: {
  cell: PanelCell;
  repo: string;
  onAdmin(a: AdminAction): void;
  healLog?: PanelState["healLog"];
}) {
  const panel = usePanel();
  const { launcher } = panel;
  const branch = `cell/${cell.id}`;
  const gh = REPO_OK.test(repo) ? `https://github.com/${repo}` : null;
  const resumable = isResumable(cell);
  const meta = displayMeta(cell);
  const metaText = `var(--status-text-${resumable ? "resume" : cell.status}, ${meta.color})`;
  const canOpenChat = (cell.status === "running" || cell.status === "expired") && !resumable;
  // a ready cell that only has a reservation: one-click "Cancel reservation" (no admin key) instead of Release
  const reservedOnly = cell.status === "ready" && !!cell.reservedBy;
  const reservedAt = reservedOnly ? (cell.reservedAt ?? null) : null;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!reservedAt) return undefined;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [reservedAt]);
  const left = reservationSecondsLeft(reservedAt, now);
  const leftText = left === null ? null : left === 0 ? "expiring" : `${formatLeft(left)} left`;
  const [cancelling, setCancelling] = useState(false);
  const onCancelReservation = () => {
    if (cancelling) return;
    setCancelling(true);
    Promise.resolve()
      .then(() => unreserve(repo, cell.id))
      .then((r) => {
        if (!r.ok) throw new Error(r.result || "Could not cancel the reservation");
        void Promise.resolve(panel.refreshAfterAction?.(cell.id, { status: "ready", clearOwner: true })).catch(() => {});
        panel.toast?.("Reservation cancelled", "success");
      })
      .catch((e: unknown) => panel.toast?.(e instanceof Error ? e.message : String(e), "error"))
      .finally(() => setCancelling(false));
  };
  const canRelease = cell.status !== "done" && cell.status !== "waiting" && !reservedOnly;
  // a reset cell (ready, not resumable, nobody holding it) has no holder, even if this browser remembers an old start
  const holder = cell.reservedBy ?? (cell.status === "ready" && !resumable ? null : launcher.owner(cell.id)) ?? null;
  const direct = `${cell.directDependents} direct, ${cell.transitiveDependents} total dependents`;
  const subline = cell.critical ? `Critical cell \u00b7 ${direct}` : direct;
  const when = ago(cell.lastCommit?.at);
  const n = cell.allowedPaths.length;
  const heals = cell.heals ?? 0;
  const lastHeal = Array.isArray(healLog)
    ? healLog
        .filter((h) => h?.cell === cell.id)
        .reduce<{ at: number; note: string } | null>((best, h) => {
          const at = Date.parse(h.at);
          return Number.isNaN(at) || (best && best.at >= at) ? best : { at, note: h.note };
        }, null)
    : null;

  return (
    <div data-testid="cell-details">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[12px] font-semibold" style={{ color: metaText }}>
          {cell.id}
        </span>
        {resumable ? (
          <span
            data-testid="resume-chip"
            className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] font-semibold"
            style={{ color: metaText, borderColor: meta.color }}
          >
            <span aria-hidden="true">{meta.icon}</span>
            <span>{meta.label}</span>
          </span>
        ) : (
          <StatusChip status={cell.status} />
        )}
      </div>
      <h2 className="mb-1 mt-2 text-[22px] font-bold leading-tight text-[var(--text)]">{cell.title}</h2>
      <p className="m-0 text-[12.5px] font-medium text-[var(--muted)]">{subline}</p>
      {resumable && (
        <p data-testid="resume-note" className="mb-0 mt-2 text-[12.5px] font-semibold text-[var(--text-warning)]">
          Ready to resume, the last chat left a handoff
        </p>
      )}

      {heals > 0 && (
        <div data-testid="heal-note" className="mt-2 text-[12.5px] font-medium text-[var(--muted)]">
          <p className="m-0">{`Self-healed ${heals} ${heals === 1 ? "time" : "times"}`}</p>
          {lastHeal?.note ? <p className="m-0 mt-0.5 text-[11.5px] text-[var(--muted-3)]">{lastHeal.note}</p> : null}
          {heals >= HEAL_BUDGET && (
            <p data-testid="heal-budget" className="m-0 mt-0.5 font-semibold text-[var(--text-warning)]">
              Self-heal budget used, the Steward takes over
            </p>
          )}
        </div>
      )}

      <LeaseBar lease={cell.lease} expired={cell.status === "expired"} attempts={cell.attempts} maxAttempts={cell.maxAttempts} />

      <dl className="m-0 mt-3">
        <Field label="Branch" mono>
          {branch}
        </Field>
        <Field label="Lock sha" mono>
          {cell.sha.lock ?? DASH}
        </Field>
        <Field label="Tip sha" mono>
          {cell.sha.tip ?? DASH}
        </Field>
        <Field label="Last commit">
          {cell.lastCommit ? (when ? `${cell.lastCommit.subject} \u00b7 ${when}` : cell.lastCommit.subject) : DASH}
        </Field>
        <Field label="Next step">{cell.lastCommit?.next || DASH}</Field>
        <Field label="Holder">
          {reservedOnly ? (
            <>
              <span>{`Reserved by ${cell.reservedBy}`}</span>
              {leftText && <span data-testid="reservation-left">{` \u00b7 ${leftText}`}</span>}
            </>
          ) : (
            (holder ?? DASH)
          )}
        </Field>
        {cell.pr && gh && (
          <Field label="Pull request">
            <a className="text-[var(--accent)] underline" href={`${gh}/pull/${cell.pr.number}`} target="_blank" rel="noopener noreferrer">
              #{cell.pr.number} ({cell.pr.state})
            </a>
          </Field>
        )}
        <Field label="Files">{`${n} allowed path${n === 1 ? "" : "s"}`}</Field>
      </dl>

      <div className="mt-[18px] flex flex-col gap-[10px]">
        {canOpenChat && (
          <button type="button" className={primary} onClick={() => launcher.open(cell.id)}>
            Open chat
          </button>
        )}
        {resumable && (
          <button type="button" className={primary} onClick={() => launcher.start(cell.id)}>
            Resume
          </button>
        )}
        {cell.status === "ready" && !resumable && (
          <button type="button" className={primary} onClick={() => launcher.start(cell.id)}>
            Start
          </button>
        )}
        {canRelease && (
          <button type="button" className={danger} onClick={() => onAdmin("release")}>
            Release cell
          </button>
        )}
        {reservedOnly && (
          <button type="button" className={danger} disabled={cancelling} onClick={onCancelReservation}>
            Cancel reservation
          </button>
        )}
        {cell.status === "needs_human" && (
          <>
            <span className="mt-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--muted-3)]">Owner override</span>
            <button type="button" className={secondary} onClick={() => onAdmin("clear-feedback")}>
              Clear feedback
            </button>
          </>
        )}
        {gh && cell.sha.tip && (
          <a className={secondary} href={`${gh}/tree/${branch}`} target="_blank" rel="noopener noreferrer">
            Open branch on GitHub
          </a>
        )}
      </div>

      {cell.status === "needs_human" && (
        <p data-testid="steward-help" className="mb-0 mt-4 text-[11.5px] font-medium leading-[1.5] text-[var(--text-needs-human)]">
          {STEWARD_HELP}
        </p>
      )}
      <p className="mb-0 mt-4 text-[11.5px] font-medium leading-[1.5] text-[var(--muted-3)]">{HELP}</p>
    </div>
  );
}
