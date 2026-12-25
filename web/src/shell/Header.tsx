import { useEffect, useState } from "react";
import { formatLeft, isMock, reservationSecondsLeft, unreserve } from "../core/api";
import { Icon } from "../core/Icon";
import { readStore } from "../core/storage";
import { usePanel } from "../core/store";
import { initials, progress } from "./activity";
import InboxLauncher from "../inbox/InboxLauncher";
import ProposalsCard from "./ProposalsCard";
import RunReadyDialog from "../launch/RunReadyDialog";
import RepoSwitcher from "./RepoSwitcher";
import StewardChip from "./StewardChip";
import VersionChip from "./VersionChip";

/** localStorage key of the display name (written by the launch slot and the settings dialog). */
export const WHO_KEY = "bp_who";

/** The pulse of the freshness dot stops for people who asked for reduced motion. */
const REDUCED_MOTION_CSS = "@media (prefers-reduced-motion: reduce){.fresh-dot{animation:none !important}}";

const chip = { background: "var(--surface-2)", border: "1px solid var(--raised-border)", borderRadius: 8 } as const;

export default function Header({ onSearch }: { onSearch: () => void }) {
  const panel = usePanel();
  const { state, lastUpdated, launcher, refreshNow } = panel;
  // other test mocks of usePanel omit freshness; fall back to a live chip
  const freshness = panel.freshness ?? {
    status: "live" as const,
    ageSec: lastUpdated ? Math.max(0, Math.round((Date.now() - lastUpdated) / 1000)) : 0,
    error: null,
    stale: false,
  };
  const [runOpen, setRunOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const readyCount = (state?.cells ?? []).filter((c) => c.status === "ready").length;
  const p = progress(state?.cells ?? []);
  const who = (readStore(WHO_KEY) ?? "").trim();
  const name = who || "You";
  const secs = lastUpdated ? freshness.ageSec : null;
  const dot =
    freshness.status === "live" ? "var(--st-done)" : freshness.status === "slow" ? "var(--st-expired)" : "var(--danger)";
  const label =
    freshness.status === "live" ? "Live" : freshness.status === "slow" ? "Slow" : "Not updating";
  const onRefresh = () => {
    if (refreshing) return;
    setRefreshing(true);
    Promise.resolve(refreshNow?.())
      .catch(() => {})
      .finally(() => setRefreshing(false));
  };

  // my reservations: ready cells reserved under the exact stored display name (the value the reservation was made with)
  const stored = readStore(WHO_KEY) ?? "";
  const mine = stored ? (state?.cells ?? []).filter((c) => c.status === "ready" && c.reservedBy === stored) : [];
  const ticking = mine.some((c) => !!c.reservedAt);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!ticking) return undefined;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [ticking]);
  const lefts = mine.map((c) => reservationSecondsLeft(c.reservedAt, now)).filter((s): s is number => s !== null);
  const myLeft = lefts.length ? Math.min(...lefts) : null;
  const [cancelling, setCancelling] = useState(false);
  const onCancelMine = () => {
    if (cancelling) return;
    const repo = panel.repo || state?.repo || "";
    const ids = mine.map((c) => c.id);
    setCancelling(true);
    Promise.all(ids.map((id) => Promise.resolve().then(() => unreserve(repo, id)).then(() => null, (e: unknown) => e)))
      .then((errors) => {
        const err = errors.find((e) => e !== null);
        if (err !== undefined) panel.toast?.(err instanceof Error ? err.message : String(err), "error");
        return panel.refresh?.();
      })
      .catch(() => {})
      .finally(() => setCancelling(false));
  };

  return (
    <header
      className="flex h-14 shrink-0 items-center gap-2.5 border-b px-3 min-[1500px]:gap-4 min-[1500px]:px-5"
      style={{ background: "var(--surface)", borderColor: "var(--border)" }}
    >
      <div className="flex shrink-0 items-center gap-2.5 whitespace-nowrap" style={{ font: "700 15px var(--font-sans)" }}>
        <Icon name="logo" size={22} color="var(--accent)" />
        Blueprint
      </div>

      <RepoSwitcher />

      <StewardChip />
      <VersionChip />

      <div className="ml-2 flex shrink-0 items-center gap-2.5 whitespace-nowrap" aria-label="Progress">
        <div
          role="img"
          aria-label={`${p.merged} of ${p.total} merged, ${p.running} running, ${p.expired} lease expired`}
          className="hidden overflow-hidden min-[2200px]:flex"
          style={{ width: 180, height: 8, borderRadius: 99, background: "var(--border)" }}
        >
          <span style={{ width: `${p.pct.merged}%`, background: "var(--st-done)" }} />
          <span style={{ width: `${p.pct.running}%`, background: "var(--st-running)" }} />
          <span style={{ width: `${p.pct.expired}%`, background: "var(--st-expired)" }} />
        </div>
        <span style={{ font: "600 12.5px var(--font-sans)" }}>
          {p.merged} / {p.total} merged
        </span>
      </div>

      <span className="flex-1" />

      <InboxLauncher />
      <ProposalsCard />

      {isMock() && (
        <span
          className="flex items-center gap-2"
          style={{ background: "#2a2312", border: "1px solid #6b5620", color: "#ffd98a", borderRadius: 8, padding: "7px 11px", font: "600 12px var(--font-sans)" }}
        >
          <Icon name="warning" size={12} color="var(--danger)" />
          acct-a over 90% of 5h limit · resets 2:40 AM (sample)
        </span>
      )}

      {mine.length > 0 && (
        <span
          data-testid="my-reservations"
          className="flex shrink-0 items-center gap-1 whitespace-nowrap"
          style={{ ...chip, padding: "7px 11px", font: "600 12px var(--font-sans)" }}
        >
          {`Reserved by you: ${mine.map((c) => c.id).join(", ")}${myLeft === null ? "" : ` (${myLeft === 0 ? "expiring" : formatLeft(myLeft)})`}`}
          {" \u00b7 "}
          <button
            type="button"
            aria-label="Cancel my reservations"
            onClick={onCancelMine}
            disabled={cancelling}
            style={{ color: "var(--accent)", font: "700 12px var(--font-sans)", cursor: cancelling ? "default" : "pointer" }}
          >
            Cancel
          </button>
        </span>
      )}

      {readyCount > 0 && (
        <>
          <button
            type="button"
            onClick={() => setRunOpen(true)}
            className="shrink-0 whitespace-nowrap"
            style={{ height: 36, padding: "0 14px", borderRadius: 8, background: "var(--accent)", color: "#06142B", font: "700 12.5px var(--font-sans)" }}
          >
            Run ready ({readyCount})
          </button>
          <RunReadyDialog
            open={runOpen}
            onOpenChange={setRunOpen}
            cells={state?.cells ?? []}
            onRun={(ids) => launcher?.startMany?.(ids)}
          />
        </>
      )}

      <button
        type="button"
        onClick={onSearch}
        aria-label="Search cells"
        title="Search cells (Ctrl K)"
        className="flex w-9 shrink-0 items-center justify-center gap-2 whitespace-nowrap text-left min-[2000px]:w-[200px] min-[2000px]:justify-start min-[2000px]:px-2.5"
        style={{ ...chip, height: 36, color: "var(--muted-2)", font: "500 12.5px var(--font-sans)" }}
      >
        <svg aria-hidden="true" className="min-[2000px]:hidden" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l4 4" />
        </svg>
        <span className="hidden min-[2000px]:inline">Search cells</span>
        <span className="mono ml-auto hidden min-[2000px]:inline" style={{ font: "500 11px var(--font-mono)", color: "var(--muted-3)" }}>
          Ctrl K
        </span>
      </button>

      <style>{REDUCED_MOTION_CSS}</style>
      <button
        type="button"
        onClick={onRefresh}
        title={freshness.error ?? `${label}${secs === null ? "" : ` · ${secs}s`}`}
        aria-live="polite"
        data-status={freshness.status}
        className="flex min-h-9 min-w-6 shrink-0 items-center justify-center gap-[7px] whitespace-nowrap"
        style={{ font: "500 12px var(--font-sans)", color: "var(--muted)", cursor: "pointer" }}
      >
        <span
          aria-hidden="true"
          className="fresh-dot"
          style={{
            width: 8,
            height: 8,
            borderRadius: "50%",
            background: dot,
            animation: freshness.status === "live" ? "pulse 2s infinite" : undefined,
          }}
        />
        <span className="sr-only min-[1750px]:not-sr-only min-[1750px]:whitespace-nowrap">
          {refreshing ? "Refreshing…" : secs === null ? "Connecting…" : `${label} · ${secs}s`}
        </span>
        {/* narrower screens: the seconds alone, so the header still fits */}
        <span aria-hidden="true" className="mono inline-block min-w-[4ch] min-[1750px]:hidden">
          {refreshing || secs === null ? "…" : `${secs}s`}
        </span>
      </button>

      <span
        title={name}
        className="flex shrink-0 items-center gap-2 whitespace-nowrap py-1 pl-1 pr-1 min-[1850px]:pr-3"
        style={{ border: "1px solid var(--raised-border)", borderRadius: 99, font: "600 12px var(--font-sans)" }}
      >
        <span
          aria-hidden="true"
          className="flex items-center justify-center"
          style={{ width: 26, height: 26, borderRadius: "50%", background: "var(--accent)", color: "#06142b", font: "700 11px var(--font-sans)" }}
        >
          {initials(name)}
        </span>
        <span className="sr-only min-[1850px]:not-sr-only min-[1850px]:max-w-[140px] min-[1850px]:truncate">{name}</span>
      </span>
    </header>
  );
}
