import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useState, type FormEvent } from "react";
import { ApiError, publishProposal } from "../core/api";
import { usePanel } from "../core/store";
import type { ProposalView } from "../core/types";

export const STALE_MESSAGE = "This proposal changed since you opened it. Reload and review it again before publishing.";
const STALE_RE = /stale|no longer match|changed since/i;

export interface PublishProposalDialogProps {
  /** the proposal as it was shown; the dialog is open while this is set */
  proposal: ProposalView | null;
  onClose(): void;
}

const field =
  "h-9 w-full rounded-lg border border-[#2A3553] bg-[#18213A] px-3 text-[13px] text-[#E8ECF5] outline-none focus:border-[#5B9DFF]";
const btn =
  "h-9 cursor-pointer rounded-lg border border-[#33405E] bg-[#18213A] px-4 text-[13px] font-semibold text-[#E8ECF5] disabled:cursor-default disabled:opacity-40";
const danger =
  "h-9 cursor-pointer rounded-lg border border-[#FF6B5E] bg-[#FF6B5E] px-4 text-[13px] font-semibold text-[#1A0B09] disabled:cursor-default disabled:opacity-40";

function List({ label, items }: { label: string; items: string[] }) {
  return (
    <div className="mt-1.5">
      <div className="text-[11.5px] font-semibold text-[#A9B2C6]">{label}</div>
      {items.length === 0 ? (
        <div className="text-[12px] text-[#A9B2C6]">none</div>
      ) : (
        <ul className="m-0 list-none p-0">
          {items.map((x) => (
            <li key={x} className="mono break-all text-[12px] text-[#E8ECF5]">
              {x}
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
      toast((text || `Published ${proposal.wave}.`).slice(0, 200), "success");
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
    <Dialog.Root
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          setKey("");
          onClose();
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/60" />
        <Dialog.Content className="fixed left-1/2 top-1/2 max-h-[88vh] w-[560px] max-w-[92vw] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-[#1E2740] bg-[#0F1424] p-5 text-[#E8ECF5] shadow-xl">
          <Dialog.Title className="m-0 mb-2 text-[17px] font-bold text-[#E8ECF5]">{proposal ? `Publish ${proposal.title}?` : "Publish"}</Dialog.Title>
          <Dialog.Description className="mb-3 text-[12.5px] font-medium leading-[1.5] text-[#A9B2C6]">
            Publishing lets these commands run in CI. Review every cell below before you enter the admin key.
          </Dialog.Description>
          <div className="mb-4 flex flex-col gap-3">
            {proposal?.cells.map((c) => (
              <section key={c.id} aria-label={c.id} className="rounded-lg border border-[#1E2740] bg-[#141B2F] p-3">
                <div className="text-[13px] font-bold">
                  {c.id} {c.title}
                </div>
                <List label="Allowed paths" items={c.allowedPaths} />
                <List label="Acceptance commands" items={c.commands} />
              </section>
            ))}
          </div>
          <form onSubmit={submit}>
            <label htmlFor="bp-proposal-key" className="mb-1.5 block text-[12.5px] font-medium text-[#C6CDDD]">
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
            <div className="mt-3 flex justify-end gap-2">
              <Dialog.Close asChild>
                <button type="button" className={btn}>
                  Cancel
                </button>
              </Dialog.Close>
              <button type="submit" disabled={!key || busy} className={danger}>
                {busy ? "Working…" : "Publish"}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export default PublishProposalDialog;
