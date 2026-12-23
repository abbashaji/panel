import { QueryClient, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Modal } from "../core/Modal";
import { usePanel } from "../core/store";

/** Answer of GET /panel/api/release-status. */
export interface ReleaseStatus {
  build: { version: string | null; commit: string | null; built_at: string | null; repo: string | null };
  main: { ahead: number; commits_behind_deploy: number } | null;
  gate: { ahead: number; files_changed: boolean } | null;
}

const REFRESH_MS = 60_000;

async function getReleaseStatus(repo: string): Promise<ReleaseStatus> {
  const res = await fetch(`/panel/api/release-status?repo=${encodeURIComponent(repo)}`, { credentials: "same-origin" });
  if (!res.ok) throw new Error(`release-status ${res.status}`);
  const body = (await res.json()) as ReleaseStatus | null;
  if (!body || typeof body.build !== "object" || body.build === null) throw new Error("release-status: bad answer");
  return body;
}

function localTime(iso: string | null): string {
  if (!iso) return "unknown";
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? "unknown" : at.toLocaleString();
}

function mainText(main: ReleaseStatus["main"]): string {
  if (!main) return "unknown";
  if (main.ahead === 0) return "up to date";
  return `${main.ahead} ${main.ahead === 1 ? "commit" : "commits"} not deployed`;
}

function gateText(gate: ReleaseStatus["gate"]): string {
  if (!gate) return "unknown";
  return gate.files_changed ? "gate files changed, not promoted" : "gate up to date";
}

/** Header chip with the deployed version. Hidden until the status arrives and when the request fails. */
export default function VersionChip() {
  const { repo: selected, state } = usePanel();
  const repo = selected || state?.repo || "";
  const [open, setOpen] = useState(false);
  // its own client, so the header also renders where no QueryClientProvider is mounted
  const [client] = useState(() => new QueryClient());
  const { data, isError } = useQuery(
    {
      queryKey: ["release-status", repo],
      queryFn: () => getReleaseStatus(repo),
      enabled: repo !== "",
      staleTime: REFRESH_MS,
      refetchInterval: REFRESH_MS,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      retryOnMount: false,
      retry: false,
    },
    client,
  );
  if (!data || isError) return null;

  const version = data.build.version ?? "unknown build";
  const rows: [string, string][] = [
    ["Version", data.build.version ?? "unknown"],
    ["Commit", data.build.commit?.slice(0, 7) ?? "unknown"],
    ["Deployed at", localTime(data.build.built_at)],
    ["Main", mainText(data.main)],
    ["Gate", gateText(data.gate)],
  ];

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Deployed version: ${version}`}
        title={version}
        className="shrink-0 cursor-pointer whitespace-nowrap"
        style={{ height: 36, minWidth: 36, padding: "0 10px", borderRadius: 8, background: "var(--surface-2)", border: "1px solid var(--raised-border)", font: "600 12px var(--font-sans)" }}
      >
        <span aria-hidden="true" className="sm:hidden">
          {"\u24d8"}
        </span>
        <span className="hidden sm:inline">{version}</span>
      </button>
      <Modal open={open} onOpenChange={setOpen} title="Deployed build" size="sm">
        <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[13px]">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-[var(--muted)]">{label}</dt>
              <dd className="m-0 min-w-0 break-words font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
      </Modal>
    </>
  );
}
