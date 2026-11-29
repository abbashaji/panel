// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PanelCell } from "../core/types";
import { CellDetails } from "./CellDetails";

const h = vi.hoisted(() => ({
  unreserve: vi.fn(),
  refreshAfterAction: vi.fn(),
  toast: vi.fn(),
  launcher: { owner: () => null, open: () => {}, start: () => {}, sync: () => {} },
}));

vi.mock("../core/store", () => ({
  usePanel: () => ({ launcher: h.launcher, refreshAfterAction: h.refreshAfterAction, toast: h.toast }),
}));
vi.mock("../core/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../core/api")>()),
  unreserve: h.unreserve,
}));

const mkCell = (over: Partial<PanelCell> = {}): PanelCell => ({
  id: "C-008",
  title: "Launcher core library",
  type: "normal",
  priority: 0,
  status: "ready",
  critical: false,
  wave: 0,
  depends: [],
  blockedBy: [],
  directDependents: 0,
  transitiveDependents: 0,
  sha: { lock: null, tip: null, merged: null },
  lease: null,
  attempts: 0,
  maxAttempts: 3,
  lastCommit: null,
  reservedBy: "Sara",
  reservedAt: null,
  pr: null,
  allowedPaths: [],
  provides: [],
  inputs: [],
  ...over,
});

beforeEach(() => {
  h.unreserve.mockReset();
  h.refreshAfterAction.mockReset();
  h.toast.mockReset();
  h.refreshAfterAction.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Cancel reservation (C-121)", () => {
  it("calls unreserve once, opens no admin dialog, refreshes and toasts", async () => {
    h.unreserve.mockResolvedValue({ ok: true, result: "UNRESERVED C-008" });
    const onAdmin = vi.fn();
    render(<CellDetails cell={mkCell()} repo="o/r" onAdmin={onAdmin} />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel reservation" }));
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith("Reservation cancelled", "success"));
    expect(onAdmin).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(h.unreserve).toHaveBeenCalledTimes(1);
    expect(h.unreserve).toHaveBeenCalledWith("o/r", "C-008");
    expect(h.refreshAfterAction).toHaveBeenCalledWith("C-008", { status: "ready", clearOwner: true });
  });

  it("an error toasts its message", async () => {
    h.unreserve.mockRejectedValue(new Error("Cannot reach the panel service"));
    const onAdmin = vi.fn();
    render(<CellDetails cell={mkCell()} repo="o/r" onAdmin={onAdmin} />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel reservation" }));
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith("Cannot reach the panel service", "error"));
    expect(onAdmin).not.toHaveBeenCalled();
    expect(h.refreshAfterAction).not.toHaveBeenCalled();
  });

  it("Release cell on a running cell still opens the admin dialog", () => {
    const onAdmin = vi.fn();
    render(<CellDetails cell={mkCell({ status: "running", reservedBy: null })} repo="o/r" onAdmin={onAdmin} />);
    expect(screen.queryByRole("button", { name: "Cancel reservation" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Release cell" }));
    expect(onAdmin).toHaveBeenCalledWith("release");
    expect(h.unreserve).not.toHaveBeenCalled();
  });

  it("shows the time left, ticking every second, and 'expiring' at 0", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-30T10:00:00Z"));
    const { unmount } = render(
      <CellDetails cell={mkCell({ reservedAt: "2026-11-30T09:59:00Z" })} repo="o/r" onAdmin={() => {}} />,
    );
    expect(screen.getByText("Reserved by Sara")).toBeTruthy();
    expect(screen.getByTestId("reservation-left").textContent).toBe(" \u00b7 2:00 left");
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByTestId("reservation-left").textContent).toBe(" \u00b7 1:59 left");
    unmount();
    render(<CellDetails cell={mkCell({ reservedAt: "2026-11-30T09:56:00Z" })} repo="o/r" onAdmin={() => {}} />);
    expect(screen.getByTestId("reservation-left").textContent).toBe(" \u00b7 expiring");
  });
});
