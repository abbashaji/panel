import * as Dialog from "@radix-ui/react-dialog";
import { useState } from "react";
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
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <button type="button" className={btnClass} style={btnStyle}>
          {waiting > 0 ? `Inbox (${waiting})` : "Inbox"}
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-30 bg-black/60" />
        <Dialog.Content aria-describedby={undefined} className="fixed left-1/2 top-1/2 z-30 max-h-[88vh] w-[640px] max-w-[92vw] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border p-5" style={{ background: "var(--surface)", borderColor: "var(--border)" }}>
          <div className="mb-3 flex items-center gap-2">
            <Dialog.Title className="m-0 flex-1 text-[16px] font-bold">Owner</Dialog.Title>
            <Dialog.Close className={btnClass} style={btnStyle}>
              Close
            </Dialog.Close>
          </div>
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
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
