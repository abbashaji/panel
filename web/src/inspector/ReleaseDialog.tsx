import * as Dialog from "@radix-ui/react-dialog";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ApiError, clearFeedback, release, stewardRelease } from "../core/api";
import { Modal } from "../core/Modal";
import { usePanel } from "../core/store";

export type AdminAction = "release" | "clear-feedback" | "steward-release";

/** The exact git write each admin action performs. Shown in the confirm step before anything is sent. */
export function gitWriteText(action: AdminAction, cellId: string): string {
  if (action === "steward-release") {
    return "This releases the Steward lease so the next chat can start or resume it. No cell is changed and nothing is deleted.";
  }
  if (action === "release") {
    return `This writes ONE empty commit to branch cell/${cellId} (a hand-over takeover). No files change and nothing is deleted; the cell becomes free for the next chat to claim.`;
  }
  return `This changes the branch state of cell/${cellId}: it clears the recorded feedback so the cell can be claimed again (a takeover with clear_feedback). No files change.`;
}

export interface ReleaseDialogProps {
  action: AdminAction;
  /** the dialog is open while this is set */
  cellId: string | null;
  onClose(): void;
}

const field =
  "h-9 w-full rounded-lg border border-[var(--raised-border)] bg-[var(--surface-2)] px-3 text-[13px] text-[var(--text)] outline-none focus:border-[var(--accent)]";
const btn =
  "h-9 cursor-pointer rounded-lg border border-[var(--edge)] bg-[var(--surface-2)] px-4 text-[13px] font-semibold text-[var(--text)] disabled:cursor-default disabled:opacity-40";
const primary =
  "h-9 cursor-pointer rounded-lg border border-[var(--accent)] bg-[var(--accent)] px-4 text-[13px] font-bold text-[var(--bg)] disabled:cursor-default disabled:opacity-40";
const danger =
  "h-9 cursor-pointer rounded-lg border border-[var(--danger)] bg-[var(--danger)] px-4 text-[13px] font-semibold text-[var(--bg)] disabled:cursor-default disabled:opacity-40";

/** Confirm dialog for Release / Clear feedback. The admin key lives only in this component's state and is cleared on use and on close. */
export function ReleaseDialog({ action, cellId, onClose }: ReleaseDialogProps) {
  const { repo, toast, refresh, refreshAfterAction } = usePanel();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const open = cellId !== null;
  // Modal puts its Close button first; move focus on to the key field once the dialog has taken focus.
  const focusKey = useCallback((el: HTMLInputElement | null) => {
    if (el) setTimeout(() => el.focus(), 0);
  }, []);

  useEffect(() => {
    if (!open) setKey("");
  }, [open]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!cellId || !key || busy) return;
    const typed = key;
    setKey("");
    setBusy(true);
    try {
      if (action === "steward-release") {
        const r = await stewardRelease(repo, typed);
        toast((r.result || "Steward released.").slice(0, 200), "success");
        if (typeof refresh === "function") void Promise.resolve(refresh()).catch(() => {});
        onClose();
        return;
      }
      const answer = action === "release" ? await release(repo, cellId, typed) : await clearFeedback(repo, cellId, typed);
      // tolerate a plain string answer
      const text = typeof answer === "string" ? answer : answer.text;
      const cell = typeof answer === "string" ? undefined : answer.cell;
      const fallback = action === "release" ? "Released. Ready to resume." : "Feedback cleared.";
      toast((text || fallback).slice(0, 200), "success");
      if (cell && typeof refreshAfterAction === "function") {
        // the cached cell is patched synchronously here, so card and inspector change before the dialog closes
        void Promise.resolve(
          refreshAfterAction(cellId, { status: cell.status, resumable: cell.resumable, clearOwner: action === "release" }),
        ).catch(() => {});
      } else if (typeof refresh === "function") {
        void Promise.resolve(refresh()).catch(() => {});
      }
      onClose();
    } catch (err) {
      const msg =
        err instanceof ApiError && err.status === 403
          ? "Wrong admin key."
          : (err instanceof Error ? err.message : "Request failed.").slice(0, 200);
      toast(msg, "error");
    } finally {
      setBusy(false);
    }
  }

  const isSteward = action === "steward-release";
  const label = action === "clear-feedback" ? "Clear feedback" : "Release";
  return (
    <Modal
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          setKey("");
          onClose();
        }
      }}
      title={isSteward ? "Release the Steward?" : `${label} ${cellId}?`}
      description={cellId ? gitWriteText(action, cellId) : ""}
      size="sm"
    >
          <form onSubmit={submit}>
            <label htmlFor="bp-admin-key" className="mb-1.5 block text-[12.5px] font-medium text-[var(--muted)]">
              Admin key (typed for this action only, never stored)
            </label>
            <input
              id="bp-admin-key"
              ref={focusKey}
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
              <button type="submit" disabled={!key || busy} className={action === "clear-feedback" ? primary : danger}>
                {busy ? "Working…" : isSteward ? "Release the Steward" : `${label} ${cellId}`}
              </button>
            </div>
          </form>
    </Modal>
  );
}

export default ReleaseDialog;
