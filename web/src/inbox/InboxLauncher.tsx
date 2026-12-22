import { useState } from "react";
import Modal from "../core/Modal";
import { usePanel } from "../core/store";
import InboxSection from "./InboxSection";
import NewProject from "./NewProject";
import StatusSection from "./StatusSection";
import TeamPage from "./TeamPage";
import { btnClass, btnStyle, KeyField } from "./ui";

const TABS = ["Inbox", "Status", "Team", "New project"] as const;

/** Button and dialog of the owner surface. The admin key lives only in this component's state (tab memory). */
export default function InboxLauncher() {
  const panel = usePanel();
  const state = panel.state;
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<(typeof TABS)[number]>("Inbox");
  const [adminKey, setAdminKey] = useState("");

  const inbox = state?.inbox;
  const waiting = Object.values(inbox?.artifacts ?? {}).reduce((n, l) => n + l.length, 0) + (inbox?.pending_gate ? 1 : 0) + (inbox?.plan_due?.length ?? 0) + (inbox?.genesis_due ? 1 : 0);
  const shared = { repo: panel.repo, adminKey, onBadKey: () => setAdminKey(""), notify: panel.toast };

  return (
    <>
      <button
        type="button"
        className={btnClass}
        style={btnStyle}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={(e) => {
          e.currentTarget.focus(); // not every browser focuses a clicked button; Modal returns focus here
          setOpen(true);
        }}
      >
        {waiting > 0 ? `Inbox (${waiting})` : "Inbox"}
      </button>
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
          {tab === "Inbox" && <InboxSection key={panel.repo} inbox={inbox} {...shared} onDone={() => void panel.refresh().catch(() => {})} />}
          {tab === "Status" && <StatusSection status={state?.status} />}
          {tab === "Team" && <TeamPage key={panel.repo} {...shared} />}
          {tab === "New project" && <NewProject adminKey={shared.adminKey} onBadKey={shared.onBadKey} notify={shared.notify} />}
      </Modal>
    </>
  );
}
