import { useEffect, useState, type ReactNode } from "react";
import Modal from "../core/Modal";
import { OPEN_INBOX_EVENT } from "../core/openInbox";
import { usePanel } from "../core/store";
import InboxSection from "./InboxSection";
import NewProject from "./NewProject";
import ProjectsPage from "./ProjectsPage";
import { waitingCount } from "./plan_model";
import StatusSection from "./StatusSection";
import TeamPage from "./TeamPage";
import { btnClass, btnStyle, KeyField } from "./ui";

const TABS = ["Inbox", "Status", "Team", "Projects", "New project"] as const;

interface DockButtonProps {
  label: string;
  count: number;
  icon: ReactNode;
  expanded: boolean;
  onOpen(): void;
}

/** A header trigger of a dialog. Below 640 px only the icon (and a dot when something waits) shows; the label stays the accessible name. */
export function DockButton({ label, count, icon, expanded, onOpen }: DockButtonProps) {
  const text = count > 0 ? `${label} (${count})` : label;
  return (
    <button
      type="button"
      title={text}
      aria-haspopup="dialog"
      aria-expanded={expanded}
      onClick={(e) => {
        e.currentTarget.focus(); // not every browser focuses a clicked button; Modal returns focus here
        onOpen();
      }}
      className="relative inline-flex min-h-9 min-w-9 shrink-0 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-[var(--raised-border)] bg-[var(--surface-2)] px-2 text-[12.5px] font-semibold text-[var(--text)] sm:px-3 [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11"
    >
      <svg aria-hidden="true" className="sm:hidden" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {icon}
      </svg>
      {count > 0 && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[var(--accent)] sm:hidden" />}
      <span className="sr-only sm:not-sr-only">{text}</span>
    </button>
  );
}

/** Button and dialog of the owner surface. The admin key lives only in this component's state (tab memory). */
export default function InboxLauncher() {
  const panel = usePanel();
  const state = panel.state;
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<(typeof TABS)[number]>("Inbox");
  const [adminKey, setAdminKey] = useState("");

  useEffect(() => {
    const show = () => {
      setTab("Inbox");
      setOpen(true);
    };
    window.addEventListener(OPEN_INBOX_EVENT, show);
    return () => window.removeEventListener(OPEN_INBOX_EVENT, show);
  }, []);

  const inbox = state?.inbox;
  const waiting = waitingCount(inbox);
  const shared = { repo: panel.repo, adminKey, onBadKey: () => setAdminKey(""), notify: panel.toast };

  return (
    <>
      <DockButton
        label="Inbox"
        count={waiting}
        expanded={open}
        onOpen={() => setOpen(true)}
        icon={<path d="M3 13l3-8h12l3 8v6H3zM3 13h5l2 3h4l2-3h5" />}
      />
      <Modal open={open} onOpenChange={setOpen} title="Owner" size="lg">
          <div role="tablist" className="mb-3 flex gap-1">
            {TABS.map((t) => (
              <button key={t} type="button" role="tab" aria-selected={tab === t} className={btnClass} style={{ ...btnStyle, background: tab === t ? "var(--surface-2)" : "transparent" }} onClick={() => setTab(t)}>
                {t}
              </button>
            ))}
          </div>
          {tab !== "Status" && (
            <div className="mb-4">
              <KeyField label={"Admin key for approvals, the invite list and new projects (kept in this tab's memory only)"} value={adminKey} onChange={setAdminKey} />
            </div>
          )}
          {tab === "Inbox" && <InboxSection key={panel.repo} inbox={inbox} plans={state?.plans} {...shared} onDone={() => void panel.refresh().catch(() => {})} />}
          {tab === "Status" && <StatusSection status={state?.status} />}
          {tab === "Team" && <TeamPage key={panel.repo} {...shared} />}
          {tab === "Projects" && <ProjectsPage adminKey={shared.adminKey} onBadKey={shared.onBadKey} notify={shared.notify} />}
          {tab === "New project" && <NewProject adminKey={shared.adminKey} onBadKey={shared.onBadKey} notify={shared.notify} />}
      </Modal>
    </>
  );
}
