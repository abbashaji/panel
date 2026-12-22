import * as Dialog from "@radix-ui/react-dialog";
import { useRef, type ReactNode } from "react";

export interface ModalProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg";
}

const WIDTHS = { sm: "sm:w-[420px]", md: "sm:w-[560px]", lg: "sm:w-[640px]" };

/** The one dialog of the app: a bottom sheet below 640 px, centred from there up. */
export function Modal({ open, onOpenChange, title, description, children, footer, size = "md" }: ModalProps) {
  // There is no Dialog.Trigger here, so remember what had focus and give it back on close.
  const opener = useRef<HTMLElement | null>(null);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="modal-overlay fixed inset-0 z-[var(--z-overlay)] bg-[var(--scrim)]" />
        <Dialog.Content
          {...(description ? {} : { "aria-describedby": undefined })}
          onOpenAutoFocus={() => {
            opener.current = document.activeElement as HTMLElement | null;
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            opener.current?.focus();
          }}
          className={`modal-content fixed inset-x-0 bottom-0 z-[var(--z-dialog)] flex max-h-[calc(100dvh-2rem)] w-full flex-col overflow-hidden rounded-t-xl border border-[var(--border)] bg-[var(--surface)] pb-[var(--safe-bottom)] text-[var(--text)] shadow-xl sm:inset-0 sm:m-auto sm:h-fit sm:max-w-[calc(100vw-2rem)] sm:rounded-xl sm:pb-0 ${WIDTHS[size]}`}
        >
          <div className="flex shrink-0 items-center gap-2 px-5 pt-3 pb-2">
            <Dialog.Title className="m-0 min-w-0 flex-1 text-[16px] font-bold">{title}</Dialog.Title>
            <Dialog.Close className="min-h-11 min-w-11 cursor-pointer rounded-lg border border-[var(--border)] bg-transparent px-3 text-[13px] font-semibold text-[var(--text)]">
              Close
            </Dialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5">
            {description && <Dialog.Description className="mt-0 mb-3 text-[12.5px] font-medium leading-[1.5] text-[var(--muted)]">{description}</Dialog.Description>}
            {children}
          </div>
          {footer && <div className="flex shrink-0 justify-end gap-2 border-t border-[var(--border)] px-5 py-3">{footer}</div>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export default Modal;
