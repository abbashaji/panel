import { useEffect, useState, type FormEvent } from "react";
import { ApiError, publishProposal } from "../core/api";
import Modal from "../core/Modal";
import { usePanel } from "../core/store";
import type { ProposalView } from "../core/types";
import { visible } from "../inbox/plan_model";

export const STALE_MESSAGE = "This proposal changed since you opened it. Reload and review it again before publishing.";
const STALE_RE = /stale|no longer match|changed since/i;

export interface PublishProposalDialogProps {
  /** the proposal as it was shown; the dialog is open while this is set */
  proposal: ProposalView | null;
  onClose(): void;
}

const field =
  "h-9 w-full rounded-lg border border-[var(--raised-border)] bg-[var(--surface-2)] px-3 text-[13px] text-[var(--text)] outline-none focus:border-[var(--accent)]";
const btn =
  "h-9 cursor-pointer rounded-lg border border-[var(--raised-border)] bg-[var(--surface-2)] px-4 text-[13px] font-semibold text-[var(--text)] disabled:cursor-default disabled:opacity-40";
const danger =
  "h-9 cursor-pointer rounded-lg border border-[var(--danger)] bg-[var(--danger)] px-4 text-[13px] font-semibold text-[var(--bg)] disabled:cursor-default disabled:opacity-40";

function List({ label, items }: { label: string; items: string[] }) {
  return (
    <div className="mt-1.5">
      <div className="text-[11.5px] font-semibold text-[var(--muted)]">{label}</div>
      {items.length === 0 ? (
        <div className="text-[12px] text-[var(--muted)]">none</div>
      ) : (
        <ul className="m-0 list-none p-0">
          {items.map((x) => (
            <li key={x} className="mono break-all text-[12px] text-[var(--text)]">
              {visible(x)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Review and publish a proposed wave. Shows every cell, allowed path and acceptance command before the admin key is asked. The key lives only in this component's state and is cleared on use and on close. */
export function PublishProposalDialog({ proposal, onClose }: PublishProposalDialogProps) {
  const { repo, toast, refresh } = usePanel();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const open = proposal !== null;

  useEffect(() => {
    if (!open) setKey("");
  }, [open]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!proposal || !key || busy) return;
    const typed = key;
    setKey("");
    setBusy(true);
    try {
      const text = await publishProposal(repo, proposal.wave, proposal.treeSha, typed);
      if (STALE_RE.test(text)) {
        toast(STALE_MESSAGE, "error");
        if (typeof refresh === "function") void Promise.resolve(refresh()).catch(() => {});
        onClose();
        return;
      }
      toast((text || `Published ${visible(proposal.wave)}.`).slice(0, 200), "success");
      if (typeof refresh === "function") void Promise.resolve(refresh()).catch(() => {});
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        toast("Wrong admin key.", "error");
      } else if (err instanceof ApiError && (err.status === 409 || STALE_RE.test(err.message))) {
        toast(STALE_MESSAGE, "error");
        if (typeof refresh === "function") void Promise.resolve(refresh()).catch(() => {});
        onClose();
      } else {
        toast((err instanceof Error ? err.message : "Request failed.").slice(0, 200), "error");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          setKey("");
          onClose();
        }
      }}
      title={proposal ? `Publish ${visible(proposal.title)}?` : "Publish"}
      description="Publishing lets these commands run in CI. Review every cell below before you enter the admin key."
      footer={
        <>
          <button type="button" className={btn} onClick={() => {
            setKey("");
            onClose();
          }}>
            Cancel
          </button>
          <button type="submit" form="bp-proposal-form" disabled={!key || busy} className={danger}>
            {busy ? "Working…" : "Publish"}
          </button>
        </>
      }
    >
          <div className="mb-4 flex flex-col gap-3">
            {proposal?.cells.map((c) => (
              <section key={c.id} aria-label={visible(c.id)} className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-3">
                <div className="text-[13px] font-bold">
                  {visible(c.id)} {visible(c.title)}
                </div>
                <List label="Allowed paths" items={c.allowedPaths} />
                <List label="Acceptance commands" items={c.commands} />
              </section>
            ))}
          </div>
          <form id="bp-proposal-form" onSubmit={submit}>
            <label htmlFor="bp-proposal-key" className="mb-1.5 block text-[12.5px] font-medium text-[var(--muted)]">
              Admin key (typed for this action only, never stored)
            </label>
            <input
              id="bp-proposal-key"
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={key}
              onChange={(e) => setKey(e.target.value)}
              className={field}
            />
          </form>
    </Modal>
  );
}

export default PublishProposalDialog;
