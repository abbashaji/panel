import { useState } from "react";
import type { PanelInboxArtifact, PanelPlan } from "../core/types";
import { failure, ownerPost, thrown } from "./api";
import { canApprove, planSteps, visible } from "./plan_model";
import { btnClass, btnStyle, fieldClass, fieldStyle, KeyField, muted, type Notify } from "./ui";

type Verdict = "approve" | "reject" | "change";

function Lines({ label, items }: { label: string; items: string[] }) {
  return (
    <>
      <div className="mt-1 text-[11.5px]" style={muted}>
        {label}
      </div>
      <ul className="mono m-0 list-none p-0 text-[12px]">
        {items.map((t, i) => (
          <li key={i} className="whitespace-pre-wrap break-all">
            {visible(t)}
          </li>
        ))}
      </ul>
    </>
  );
}

function Graph({ plan }: { plan: PanelPlan }) {
  return (
    <div className="my-2">
      <div className="text-[12px]">
        For {plan.intent}. {plan.continues ? "Another wave follows this one." : "This is the last wave."}
      </div>
      {planSteps(plan.cells).map((step, n) => (
        <div key={n} className="mt-2">
          <div className="text-[12px] font-semibold">Step {n + 1}</div>
          {step.map((c) => (
            <div key={c.id} className="mt-1 border-l pl-2" style={{ borderColor: "var(--border)" }}>
              <div className="text-[12.5px]">
                <span className="mono">{c.id}</span> {visible(c.title)}
              </div>
              <div className="text-[11.5px]" style={muted}>
                {c.dependencies.length ? `After ${c.dependencies.join(", ")}` : "No dependencies"}
              </div>
              <Lines label="Allowed paths" items={c.allowed_paths} />
              <Lines label="Acceptance commands" items={c.commands} />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

interface Props {
  kind: string;
  item: PanelInboxArtifact;
  repo: string;
  notify: Notify;
  onDone(): void;
}

/** A proposed plan. Its key is typed for one action and cleared at once (OD-2). */
export default function PlanItem({ kind, item, repo, notify, onDone }: Props) {
  const [note, setNote] = useState("");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);

  async function send(verdict: Verdict) {
    const typed = key;
    setKey("");
    setBusy(true);
    try {
      const text = note.trim();
      const a = await ownerPost("/approvals", { repo, target: item.path, blob: item.blob, verdict, ...(text ? { note: text } : {}), admin_key: typed });
      if (a.ok) {
        setNote("");
        notify(`Recorded ${verdict} for ${item.id}.`, "success");
        onDone();
      } else {
        notify(failure(a), "error");
        if (a.status === 409) onDone();
      }
    } catch (e) {
      notify(thrown(e), "error");
    } finally {
      setBusy(false);
    }
  }

  const off = busy || !key;
  const noted = !!note.trim();
  return (
    <li aria-label={item.id} className="rounded-lg border p-3" style={{ borderColor: "var(--border)" }}>
      <div className="text-[13px] font-semibold">
        {item.id} {item.title}
      </div>
      <div className="mono break-all text-[11.5px]" style={muted}>
        {kind}: {item.path}
      </div>
      {item.plan ? <Graph plan={item.plan} /> : <p className="my-2 text-[12px]">The contents of this plan cannot be read, so it cannot be approved. You can reject it or ask for a change.</p>}
      <input aria-label={`Note for ${item.id}`} placeholder="Note (needed to reject or ask for a change)" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className={`${fieldClass} my-2`} style={fieldStyle} />
      <KeyField label={`Admin key for ${item.id} (typed every time)`} value={key} onChange={setKey} />
      <div className="mt-2 flex gap-2">
        {canApprove(kind, item) && (
          <button type="button" className={btnClass} style={btnStyle} disabled={off} onClick={() => void send("approve")}>
            Approve
          </button>
        )}
        <button type="button" className={btnClass} style={btnStyle} disabled={off || !noted} onClick={() => void send("reject")}>
          Reject
        </button>
        <button type="button" className={btnClass} style={btnStyle} disabled={off || !noted} onClick={() => void send("change")}>
          Ask for change
        </button>
      </div>
    </li>
  );
}
