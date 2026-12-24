import { useState, type FormEvent } from "react";
import { ApiError, rejectProposal } from "../core/api";
import Modal from "../core/Modal";
import { usePanel } from "../core/store";
import type { ProposalView } from "../core/types";
import { DockButton } from "../inbox/InboxLauncher";
import { visible } from "../inbox/plan_model";
import PublishProposalDialog from "./PublishProposalDialog";

const STATUS_LABEL: Record<ProposalView["status"], string> = {
  proposed: "Proposed",
  published: "Published",
  partial: "Partially published",
};

const cancelBtn =
  "h-9 cursor-pointer rounded-lg border border-[var(--raised-border)] bg-[var(--surface-2)] px-4 text-[13px] font-semibold text-[var(--text)]";
const dangerBtn =
  "h-9 cursor-pointer rounded-lg border border-[var(--danger)] bg-[var(--danger)] px-4 text-[13px] font-semibold text-[var(--bg)] disabled:cursor-default disabled:opacity-40";

/** Confirmation for rejecting a proposal. Mounted only while open, so the typed key is gone once it closes. */
function RejectProposalDialog({ proposal, onClose }: { proposal: ProposalView; onClose(): void }) {
  const { repo, toast, refresh } = usePanel();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);

  function reload() {
    if (typeof refresh === "function") void Promise.resolve(refresh()).catch(() => {});
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!key || busy) return;
    const typed = key;
    setKey("");
    setBusy(true);
    try {
      await rejectProposal(repo, proposal.wave, proposal.treeSha, typed);
      toast(`Rejected ${visible(proposal.wave)}.`, "success");
      reload();
      onClose();
    } catch (err) {
      toast((err instanceof Error ? err.message : "Request failed.").slice(0, 200), "error");
      // gone or changed: what is on screen is out of date
      if (err instanceof ApiError && (err.status === 404 || err.status === 409)) {
        reload();
        onClose();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
      title={`Reject ${visible(proposal.title)}?`}
      description="Enter the admin key to reject this proposal."
      footer={
        <>
          <button type="button" className={cancelBtn} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="bp-reject-form" disabled={!key || busy} className={dangerBtn}>
            {busy ? "Working…" : "Reject proposal"}
          </button>
        </>
      }
    >
      <form id="bp-reject-form" onSubmit={submit}>
        <label htmlFor="bp-reject-key" className="mb-1.5 block text-[12.5px] font-medium text-[var(--muted)]">
          Admin key (typed for this action only, never stored)
        </label>
        <input
          id="bp-reject-key"
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={key}
          onChange={(e) => setKey(e.target.value)}
          className="h-9 w-full rounded-lg border border-[var(--raised-border)] bg-[var(--surface-2)] px-3 text-[13px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
        />
      </form>
    </Modal>
  );
}

/** Button and dialog for the proposals of the state. A proposed one shows its cells and a Publish button; every one that is not published has a Reject button. Hidden when there are none. */
export default function ProposalsCard() {
  const { state } = usePanel();
  // the proposal as it was shown when Publish was clicked; the dialog publishes exactly this tree sha
  const [reviewing, setReviewing] = useState<ProposalView | null>(null);
  const [open, setOpen] = useState(false);
  const [rejecting, setRejecting] = useState<ProposalView | null>(null);
  const proposals = state?.proposals ?? [];
  if (proposals.length === 0) {
    // so the dialog does not reopen by itself when proposals come back
    if (open) setOpen(false);
    if (reviewing) setReviewing(null);
    if (rejecting) setRejecting(null);
    return null;
  }

  return (
    <>
      <DockButton
        label="Proposals"
        count={proposals.filter((p) => p.status === "proposed").length}
        expanded={open}
        onOpen={() => setOpen(true)}
        icon={<path d="M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h7" />}
      />
      <Modal open={open} onOpenChange={setOpen} title="Proposals" size="md">
      <ul className="m-0 flex list-none flex-col gap-2 p-0" style={{ font: "500 12.5px var(--font-sans)" }}>
        {proposals.map((p) => (
          <li key={p.wave}>
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate" style={{ font: "600 12.5px var(--font-sans)", color: p.status === "proposed" ? undefined : "var(--muted)" }}>
                {visible(p.title)}
              </span>
              <span style={{ color: "var(--muted)", font: "500 12px var(--font-sans)" }}>{STATUS_LABEL[p.status]}</span>
            </div>
            {p.status === "proposed" && (
                <ul className="m-0 mt-1.5 flex list-none flex-col gap-1 p-0">
                  {p.cells.map((c) => (
                    <li key={c.id} style={{ color: "var(--muted)" }}>
                      <span className="mono">{visible(c.id)}</span> {visible(c.title)}
                      <span className="block text-[11.5px]">depends on: {c.after.length > 0 ? c.after.map(visible).join(", ") : "none"}</span>
                    </li>
                  ))}
                </ul>
            )}
            {p.status !== "published" && (
              <div className="mt-2 flex gap-2">
                {p.status === "proposed" && (
                  <button
                    type="button"
                    onClick={() => setReviewing(p)}
                    style={{ height: 28, padding: "0 10px", borderRadius: 7, font: "600 12px var(--font-sans)", background: "var(--accent)", color: "#06142B" }}
                  >
                    Publish
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setRejecting(p)}
                  style={{ height: 28, padding: "0 10px", borderRadius: 7, font: "600 12px var(--font-sans)", border: "1px solid var(--danger)", color: "var(--danger)" }}
                >
                  Reject
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <PublishProposalDialog proposal={reviewing} onClose={() => setReviewing(null)} />
      {rejecting && <RejectProposalDialog proposal={rejecting} onClose={() => setRejecting(null)} />}
      </Modal>
    </>
  );
}
