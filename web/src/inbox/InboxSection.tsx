import { useState } from "react";
import type { PanelInbox, PanelInboxArtifact, PanelPlanRow, PendingGate } from "../core/types";
import { failure, ownerPost, thrown } from "./api";
import { genesisNote, genesisText, startPath } from "./genesis_model";
import PlanItem from "./PlanItem";
import { activeRow, dueText, isPlan } from "./plan_model";
import { btnClass, btnStyle, fieldClass, fieldStyle, KeyField, muted, Section, type Notify } from "./ui";

interface Common {
  repo: string;
  notify: Notify;
  onDone(): void;
}
interface KeyProps {
  adminKey: string;
  onBadKey(): void;
}
type Verdict = "approve" | "reject" | "change";

function Item({ kind, item, repo, adminKey, onBadKey, notify, onDone }: Common & KeyProps & { kind: string; item: PanelInboxArtifact }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function send(verdict: Verdict) {
    setBusy(true);
    try {
      const text = note.trim();
      const a = await ownerPost("/approvals", { repo, target: item.path, blob: item.blob, verdict, ...(text ? { note: text } : {}), admin_key: adminKey });
      if (a.ok) {
        setNote("");
        notify(`Recorded ${verdict} for ${item.id}.`, "success");
        onDone();
      } else {
        if (a.status === 403 && a.data.code !== "not_approver") onBadKey();
        notify(failure(a), "error");
        if (a.status === 409) onDone();
      }
    } catch (e) {
      notify(thrown(e), "error");
    } finally {
      setBusy(false);
    }
  }

  const off = busy || !adminKey;
  return (
    <li aria-label={item.id} className="rounded-lg border p-3" style={{ borderColor: "var(--border)" }}>
      <div className="text-[13px] font-semibold">
        {item.id} {item.title}
      </div>
      <div className="mono break-all text-[11.5px]" style={muted}>
        {kind}: {item.path}
      </div>
      <input aria-label={`Note for ${item.id}`} placeholder="Note (needed to ask for a change)" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className={`${fieldClass} my-2`} style={fieldStyle} />
      <div className="flex gap-2">
        <button type="button" className={btnClass} style={btnStyle} disabled={off} onClick={() => void send("approve")}>
          Approve
        </button>
        <button type="button" className={btnClass} style={btnStyle} disabled={off} onClick={() => void send("reject")}>
          Reject
        </button>
        <button type="button" className={btnClass} style={btnStyle} disabled={off || !note.trim()} onClick={() => void send("change")}>
          Ask for change
        </button>
      </div>
    </li>
  );
}

function Gate({ gate, repo, notify, onDone }: Common & { gate: PendingGate }) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [commands, setCommands] = useState("");

  async function promote() {
    const typed = key;
    setKey("");
    setCommands("");
    setBusy(true);
    try {
      const a = await ownerPost("/gate/promote", { repo, main_sha: gate.main_sha, admin_key: typed });
      if (a.ok) {
        notify("Gate promoted.", "success");
        onDone();
      } else {
        const i = a.data.instructions;
        if (i) setCommands(Array.isArray(i) ? i.join("\n") : String(i));
        notify(failure(a), "error");
        if (a.data.code === "main_moved" || a.data.code === "nothing_pending") onDone();
      }
    } catch (e) {
      notify(thrown(e), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title="Gate changes">
      <ul className="mono m-0 mb-2 list-none p-0 text-[12px]">
        {gate.changed_files.map((f) => (
          <li key={f}>{f}</li>
        ))}
      </ul>
      <KeyField label="Admin key to promote (typed every time)" value={key} onChange={setKey} />
      <button type="button" className={`${btnClass} mt-2`} style={btnStyle} disabled={busy || !key} onClick={() => void promote()}>
        Promote
      </button>
      {commands && (
        <div role="status" className="mt-2 text-[12px]">
          The panel may not move the tag. Run these yourself:
          <pre className="mono overflow-x-auto">{commands}</pre>
        </div>
      )}
    </Section>
  );
}

export default function InboxSection({ inbox, plans, ...p }: Common & KeyProps & { inbox?: PanelInbox; plans?: PanelPlanRow[] }) {
  const all = Object.entries(inbox?.artifacts ?? {});
  const groups = all.map(([kind, items]) => [kind, items.filter((i) => !i.sentBack)] as const).filter(([, items]) => items.length > 0);
  const sentBack = all.flatMap(([kind, items]) => items.filter((i) => i.sentBack).map((item) => ({ kind, item })));
  const decisions = inbox?.decisions_in_force ?? [];
  if (!inbox) return <p style={muted}>Nothing waits for you.</p>;
  const due = inbox.plan_due ?? [];
  const genesis = inbox.genesis_due;
  const note = genesis ? genesisNote(genesis) : null;
  return (
    <>
      {genesis && (
        <Section title="Genesis due">
          <p className="m-0 text-[12.5px]">{genesisText(genesis)}</p>
          {note && (
            <p className="m-0 mt-1 whitespace-pre-wrap break-words text-[12px]" style={muted}>
              Reject note: {note}
            </p>
          )}
          <a href={startPath(p.repo)} target="_blank" rel="noreferrer" className={`${btnClass} mt-2 inline-block no-underline`} style={btnStyle}>
            Start
          </a>
        </Section>
      )}
      {due.length > 0 && (
        <Section title="Plan due">
          <ul className="m-0 list-none p-0 text-[12.5px]">
            {due.map((d) => (
              <li key={d.intent}>{dueText(d, plans)}</li>
            ))}
          </ul>
          {due.some((d) => !activeRow(d, plans)) && (
            <p className="m-0 mt-1 text-[12px]" style={muted}>
              Start a planning chat to write it.
            </p>
          )}
        </Section>
      )}
      {groups.length > 0 && (
        <Section title="Waiting for approval">
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {groups.flatMap(([kind, items]) => items.map((item) =>
              isPlan(kind, item) ? <PlanItem key={`${item.path}@${item.blob}`} kind={kind} item={item} repo={p.repo} notify={p.notify} onDone={p.onDone} /> : <Item key={`${item.path}@${item.blob}`} kind={kind} item={item} {...p} />,
            ))}
          </ul>
        </Section>
      )}
      {sentBack.length > 0 && (
        <Section title="Sent back">
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {sentBack.map(({ kind, item }) => (
              <li key={item.path} aria-label={item.id} className="rounded-lg border p-3" style={{ borderColor: "var(--border)" }}>
                <div className="text-[13px] font-semibold">
                  {item.id} {item.title}
                </div>
                <div className="mono break-all text-[11.5px]" style={muted}>
                  {kind}: {item.path}
                </div>
                <p className="m-0 mt-1 whitespace-pre-wrap break-words text-[12px]">
                  {item.sentBack!.verdict === "reject" ? "Rejected" : "Change asked"}
                  {item.sentBack!.note ? `: ${item.sentBack!.note}` : ""}
                </p>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {inbox.pending_gate && <Gate key={inbox.pending_gate.main_sha} gate={inbox.pending_gate} repo={p.repo} notify={p.notify} onDone={p.onDone} />}
      {decisions.length > 0 && (
        <Section title="Decisions in force">
          <ul className="m-0 list-none p-0 text-[12.5px]">
            {decisions.map((d) => (
              <li key={d.id}>
                <span className="mono">{d.id}</span> {d.rule}
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}
