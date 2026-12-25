import * as Dialog from "@radix-ui/react-dialog";
import { useRef, useState } from "react";
import { clearFeedback } from "../core/api";
import { Icon, type IconName } from "../core/Icon";
import { openInbox } from "../core/openInbox";
import { usePanel } from "../core/store";
import type { PanelPlanRow, PanelPlanState, PanelStatus } from "../core/types";
import { visible } from "../inbox/plan_model";
import { btnClass, btnStyle, KeyField, muted } from "../inbox/ui";

const LABEL: Record<PanelPlanState, string> = {
  due: "Ready to plan",
  writing: "Being written",
  needs_you: "Needs you",
  waiting: "Waiting for approval",
  sent_back: "Sent back",
  building: "Building",
  done: "Done",
};

const surface = { background: "var(--surface)", borderColor: "var(--border)", color: "var(--text)" };

// Tones are the status colors of cells. The icon and the label always go with the color.
const LOOK: Record<PanelPlanState, { tone: PanelStatus; icon: IconName }> = {
  due: { tone: "ready", icon: "play" },
  writing: { tone: "running", icon: "clock-running" },
  needs_you: { tone: "needs_human", icon: "alert-circle" },
  waiting: { tone: "needs_human", icon: "lock" },
  sent_back: { tone: "waiting", icon: "chevron-left" },
  building: { tone: "running", icon: "clock-running" },
  done: { tone: "done", icon: "check" },
};

function boxStyle(state: PanelPlanState) {
  if (state === "done" || state === "sent_back") return { ...surface, borderStyle: state === "sent_back" ? "dashed" : "solid" };
  const color = `var(--st-${LOOK[state].tone})`;
  const strong = state === "needs_you" || state === "waiting";
  return {
    background: `color-mix(in srgb, ${color} 10%, var(--card))`,
    borderColor: strong ? color : `color-mix(in srgb, ${color} 53%, transparent)`,
    color: "var(--text)",
  };
}

function Details({ plan, onOpenInbox }: { plan: PanelPlanRow; onOpenInbox(): void }) {
  const { repo, toast, refresh } = usePanel();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);

  async function clear() {
    const typed = key;
    setKey("");
    setBusy(true);
    try {
      const a = await clearFeedback(repo, plan.id, typed);
      toast(a.text || `Cleared feedback on ${plan.id}.`, "success");
      await refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Clear feedback failed.", "error");
    } finally {
      setBusy(false);
    }
  }

  const facts: [string, string | undefined][] = [
    ["Intent", plan.intent],
    ["State", LABEL[plan.state]],
    ["Cells", plan.cells.length ? plan.cells.join(", ") : "None yet"],
    ["Continues", plan.continues === undefined ? undefined : plan.continues ? "Another wave follows this one." : "This is the last wave."],
    ["Note", plan.note],
    ["Question", plan.question],
  ];
  return (
    <>
      <dl className="m-0 text-[13px]">
        {facts.map(([name, value]) =>
          value ? (
            <div key={name} className="mt-2">
              <dt className="text-[11.5px]" style={muted}>
                {name}
              </dt>
              <dd className="m-0 whitespace-pre-wrap break-words">{visible(value)}</dd>
            </div>
          ) : null,
        )}
      </dl>
      {plan.state === "waiting" && (
        <button type="button" className={`${btnClass} mt-3 mr-2`} style={btnStyle} onClick={onOpenInbox}>
          Open in Inbox
        </button>
      )}
      {plan.state === "needs_you" && (
        <div className="mt-3">
          <KeyField label={`Admin key for ${plan.id} (typed every time)`} value={key} onChange={setKey} />
          <button type="button" className={`${btnClass} mt-2`} style={btnStyle} disabled={busy || !key} onClick={() => void clear()}>
            Clear feedback
          </button>
        </div>
      )}
    </>
  );
}

/** One box per plan, above the main view. Plans are not graph nodes. */
export default function PlanRow() {
  const { state, launcher } = usePanel();
  const [openId, setOpenId] = useState<string | null>(null);
  const box = useRef<HTMLButtonElement | null>(null);
  const toInbox = useRef(false);
  const plans = [...(state?.plans ?? [])].sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
  if (!plans.length) return null;
  const open = plans.find((p) => p.id === openId);
  return (
    <section aria-label="Plans" className="shrink-0 border-b" style={{ borderColor: "var(--border)" }}>
      <ul className="m-0 flex list-none gap-2 overflow-x-auto p-2">
        {plans.map((p) => (
          <li key={p.id} className="shrink-0">
            <button type="button" aria-haspopup="dialog" onClick={(e) => {
              box.current = e.currentTarget;
              setOpenId(p.id);
            }} className="w-48 cursor-pointer rounded-lg border p-2 text-left text-[12px]" style={boxStyle(p.state)}>
              <span className="mono block font-semibold">{p.id}</span>
              <span className="block truncate">{visible(p.intent)}</span>
              <span className="flex items-center gap-1" style={{ color: `var(--status-text-${LOOK[p.state].tone}, var(--st-${LOOK[p.state].tone}))` }}>
                <Icon name={LOOK[p.state].icon} />
                {LABEL[p.state]}
              </span>
              {p.cells.length > 0 && (
                <span className="block" style={muted}>
                  {p.merged}/{p.cells.length} cells
                </span>
              )}
            </button>
            {p.state === "due" && (
              <button type="button" aria-label={`Start ${p.id}`} className={`${btnClass} mt-1 w-full`} style={btnStyle} onClick={() => launcher.start(p.id)}>
                Start
              </button>
            )}
          </li>
        ))}
      </ul>
      <Dialog.Root open={!!open} onOpenChange={(o) => !o && setOpenId(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="modal-overlay fixed inset-0 z-[var(--z-overlay)]" style={{ background: "var(--scrim)" }} />
          <Dialog.Content
            aria-describedby={undefined}
            // The Inbox opens only after this popup is gone, with the plan box focused: that is where its Modal returns focus.
            onCloseAutoFocus={(e) => {
              if (!toInbox.current) return;
              toInbox.current = false;
              e.preventDefault();
              box.current?.focus();
              openInbox();
            }}
            className="modal-content fixed inset-x-4 top-[10vh] z-[var(--z-dialog)] mx-auto max-h-[80vh] max-w-md overflow-y-auto rounded-lg border p-4" style={surface}>
            <Dialog.Title className="m-0 text-[14px] font-bold">Plan {open?.id}</Dialog.Title>
            {open && (
              <Details
                key={open.id}
                plan={open}
                onOpenInbox={() => {
                  toInbox.current = true;
                  setOpenId(null);
                }}
              />
            )}
            <Dialog.Close className={`${btnClass} mt-3`} style={btnStyle}>
              Close
            </Dialog.Close>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  );
}
