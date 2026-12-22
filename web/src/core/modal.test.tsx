import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import Modal from "./Modal";

afterEach(cleanup);

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.currentTarget.focus();
          setOpen(true);
        }}
      >
        Open
      </button>
      <Modal open={open} onOpenChange={setOpen} title="Title">
        Body
      </Modal>
    </>
  );
}

describe("Modal", () => {
  it("renders title, body and footer on the dialog layer", () => {
    render(
      <Modal open onOpenChange={() => {}} title="My title" footer={<button type="button">Save</button>}>
        My body
      </Modal>,
    );
    expect(screen.getByText("My title")).toBeTruthy();
    expect(screen.getByText("My body")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
    expect(screen.getByRole("dialog").className).toContain("var(--z-dialog)");
  });

  it("closes on Escape", () => {
    const onOpenChange = vi.fn();
    render(
      <Modal open onOpenChange={onOpenChange} title="Title">
        Body
      </Modal>,
    );
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("returns focus to the button that opened it", async () => {
    render(<Harness />);
    const opener = screen.getByRole("button", { name: "Open" });
    fireEvent.click(opener);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it("uses no hex colours", () => {
    for (const file of ["src/core/Modal.tsx", "src/inbox/InboxLauncher.tsx", "src/shell/PublishProposalDialog.tsx"]) {
      expect(readFileSync(resolve(process.cwd(), file), "utf8")).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    }
  });
});
