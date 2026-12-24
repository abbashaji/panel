import { useCallback, useEffect, useState } from "react";
import { failure, ownerGet, ownerPost, thrown } from "./api";
import { btnClass, btnStyle, muted, Section, type Notify } from "./ui";

interface Project {
  repo: string;
  installed: string;
  current: boolean;
  self: boolean;
}

interface Listing {
  kitVersion: string;
  projects: Project[];
  truncated: boolean;
}

interface Props {
  adminKey: string;
  onBadKey(): void;
  notify: Notify;
}

export default function ProjectsPage({ adminKey, onBadKey, notify }: Props) {
  const [listing, setListing] = useState<Listing | null>(null);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState("");
  const [outcome, setOutcome] = useState<{ repo: string; ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const a = await ownerGet("/projects");
      if (!a.ok || !Array.isArray(a.data.projects)) {
        setListing(null);
        setError(a.ok ? "Unexpected answer." : failure(a));
        return;
      }
      setError("");
      setListing({ kitVersion: String(a.data.kit_version ?? ""), projects: a.data.projects as Project[], truncated: a.data.truncated === true });
    } catch (e) {
      setListing(null);
      setError(thrown(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function upgrade(repo: string) {
    setConfirming("");
    setOutcome(null);
    setBusy(true);
    try {
      const a = await ownerPost("/init-blueprint", { repo, upgrade: true, admin_key: adminKey });
      if (a.status === 403 && a.data.code !== "not_approver") onBadKey();
      const text = typeof a.data.result === "string" ? a.data.result : a.ok ? "Upgraded." : failure(a);
      setOutcome({ repo, ok: a.ok, text });
      notify(a.ok ? `Upgrade of ${repo} done.` : `Upgrade of ${repo} failed.`, a.ok ? "success" : "error");
    } catch (e) {
      setOutcome({ repo, ok: false, text: thrown(e) });
      notify(`Upgrade of ${repo} failed.`, "error");
    }
    await load();
    setBusy(false);
  }

  return (
    <Section title="Projects">
      {outcome && (
        <p role={outcome.ok ? "status" : "alert"} className="m-0 mb-2 whitespace-pre-wrap break-words text-[12px]">
          {outcome.repo}: {outcome.text}
        </p>
      )}
      {error && <p role="alert" className="text-[12px]">{error}</p>}
      {!listing && !error && <p style={muted}>Loading projects.</p>}
      {listing && <p className="m-0 text-[12px]" style={muted}>Kit version {listing.kitVersion}</p>}
      {listing?.projects.length === 0 && <p style={muted}>No projects.</p>}
      <ul className="m-0 mt-2 flex list-none flex-col gap-2 p-0 text-[12.5px]">
        {listing?.projects.map((p) => (
          <li key={p.repo} aria-label={p.repo}>
            <b className="break-all">{p.repo}</b> <span className="mono">{p.installed}</span> <span style={muted}>{p.current ? "current" : "outdated"}</span>{" "}
            {p.self ? (
              <span style={muted}>upgraded by hand</span>
            ) : (
              !p.current &&
              confirming !== p.repo && (
                <button type="button" className={btnClass} style={btnStyle} disabled={busy} onClick={() => setConfirming(p.repo)}>
                  Upgrade
                </button>
              )
            )}
            {!p.self && !p.current && confirming === p.repo && (
              <div role="group" aria-label={`Confirm upgrade of ${p.repo}`} className="mt-1">
                <p className="m-0 mb-1 text-[12px]">
                  Upgrade {p.repo} to {listing.kitVersion}?{!adminKey && " Enter the admin key above first."}
                </p>
                <button type="button" className={btnClass} style={btnStyle} disabled={busy || !adminKey} onClick={() => void upgrade(p.repo)}>
                  Confirm upgrade
                </button>{" "}
                <button type="button" className={btnClass} style={btnStyle} onClick={() => setConfirming("")}>
                  Cancel
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {listing?.truncated && <p className="text-[12px]" style={muted}>More projects exist than are shown here.</p>}
    </Section>
  );
}
