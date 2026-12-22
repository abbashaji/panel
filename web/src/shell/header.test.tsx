// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PanelContextValue } from "../core/store";
import type { PanelCell, PanelState } from "../core/types";
import Header from "./Header";
import Settings from "./Settings";

const h = vi.hoisted(() => ({ panel: {} as PanelContextValue }));
vi.mock("../core/store", () => ({ usePanel: () => h.panel }));
const u = vi.hoisted(() => ({ unreserve: vi.fn() }));
vi.mock("../core/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../core/api")>()),
  unreserve: u.unreserve,
}));

const mk = (id: string, status: PanelCell["status"]) =>
  ({ id, title: id, status, lastCommit: null }) as unknown as PanelCell;

const STATE = {
  repo: "o/r",
  project: "Demo",
  mainSha: "abcdef1",
  generatedAt: "2026-11-04T00:00:00Z",
  counts: { done: 1, running: 1, ready: 0, waiting: 2, expired: 0, needs_human: 0, needs_split: 0 },
  cells: [mk("C-001", "done"), mk("C-002", "running"), mk("C-003", "waiting"), mk("C-004", "waiting")],
  bottleneck: null,
} as unknown as PanelState;

const toggleTheme = vi.fn();
const refreshNow = vi.fn(() => Promise.resolve());
const LIVE = { status: "live", ageSec: 5, error: null, stale: false };

beforeEach(() => {
  window.localStorage.clear();
  toggleTheme.mockClear();
  refreshNow.mockClear();
  h.panel = {
    state: STATE,
    lastUpdated: Date.now() - 5000,
    theme: "dark",
    toggleTheme,
    freshness: LIVE,
    refreshNow,
  } as unknown as PanelContextValue;
});
afterEach(cleanup);

describe("Header", () => {
  it("shows the repo chip, the merged progress and the live age", () => {
    render(<Header onSearch={() => {}} />);
    expect(screen.getByText(/o\/r · main/)).toBeTruthy();
    expect(screen.getByText("1 / 4 merged")).toBeTruthy();
    expect(screen.getByRole("img", { name: /1 of 4 merged, 1 running, 0 lease expired/ })).toBeTruthy();
    expect(screen.getByText(/Live · \d+s/)).toBeTruthy();
  });

  it("says Connecting before the first poll and falls back to You", () => {
    h.panel = { ...h.panel, lastUpdated: null, state: null } as unknown as PanelContextValue;
    render(<Header onSearch={() => {}} />);
    expect(screen.getByText("Connecting…")).toBeTruthy();
    expect(screen.getByText("You")).toBeTruthy();
  });

  it("user chip uses the saved display name", () => {
    window.localStorage.setItem("bp_who", "Ali Work");
    render(<Header onSearch={() => {}} />);
    expect(screen.getByText("Ali Work")).toBeTruthy();
    expect(screen.getByText("AW")).toBeTruthy();
  });

  it("shows Slow with an amber dot and the error as title", () => {
    h.panel = {
      ...h.panel,
      freshness: { status: "slow", ageSec: 18, error: "GitHub is rate limiting; retrying in 20s", stale: false },
    } as unknown as PanelContextValue;
    render(<Header onSearch={() => {}} />);
    const chip = screen.getByRole("button", { name: /Slow · 18s/ });
    expect(chip.getAttribute("title")).toBe("GitHub is rate limiting; retrying in 20s");
    expect(chip.getAttribute("aria-live")).toBe("polite");
  });

  it("shows Not updating when stale", () => {
    h.panel = {
      ...h.panel,
      freshness: { status: "stale", ageSec: 47, error: "Cannot reach the panel service", stale: true },
    } as unknown as PanelContextValue;
    render(<Header onSearch={() => {}} />);
    const chip = screen.getByRole("button", { name: /Not updating · 47s/ });
    expect(chip.getAttribute("title")).toBe("Cannot reach the panel service");
  });

  it("clicking the chip runs refreshNow and shows Refreshing… while it runs", async () => {
    let done: () => void = () => {};
    refreshNow.mockImplementationOnce(() => new Promise<void>((r) => (done = r)));
    render(<Header onSearch={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /Live · 5s/ }));
    expect(refreshNow).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Refreshing…")).toBeTruthy();
    await act(async () => {
      done();
    });
    expect(screen.queryByText("Refreshing…")).toBeNull();
    expect(screen.getByText(/Live · 5s/)).toBeTruthy();
  });

  it("docks the Inbox button, and Proposals only when there are some", () => {
    render(<Header onSearch={() => {}} />);
    expect(screen.getByRole("button", { name: "Inbox" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Proposals/ })).toBeNull();
  });

  it("the search box opens the palette", () => {
    const onSearch = vi.fn();
    render(<Header onSearch={onSearch} />);
    fireEvent.click(screen.getByRole("button", { name: "Search cells" }));
    expect(onSearch).toHaveBeenCalled();
  });
});

describe("Header Run ready button", () => {
  const withReady = (...ids: string[]) =>
    ({ ...STATE, cells: [...STATE.cells, ...ids.map((id) => ({ ...mk(id, "ready"), title: `Title of ${id}` }))] }) as unknown as PanelState;

  it("is hidden when no cell is ready", () => {
    render(<Header onSearch={() => {}} />);
    expect(screen.queryByRole("button", { name: /Run ready/ })).toBeNull();
  });

  it("shows the ready count and opens the dialog with the ready cells only", () => {
    h.panel = { ...h.panel, state: withReady("C-010", "C-011") } as unknown as PanelContextValue;
    render(<Header onSearch={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Run ready (2)" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByText("C-010")).toBeTruthy();
    expect(screen.getByText("C-011")).toBeTruthy();
    expect(screen.queryByText("C-002")).toBeNull();
  });

  it("Run calls launcher.startMany with the ticked ids and closes the dialog", () => {
    const startMany = vi.fn();
    h.panel = { ...h.panel, state: withReady("C-010", "C-011"), launcher: { startMany } } as unknown as PanelContextValue;
    render(<Header onSearch={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Run ready (2)" }));
    fireEvent.click(screen.getByRole("checkbox", { name: /C-011/ }));
    fireEvent.click(screen.getByRole("button", { name: "Run 1 cells" }));
    expect(startMany).toHaveBeenCalledWith(["C-010"]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("Settings", () => {
  it("saves a valid display name to localStorage and rejects an invalid one", () => {
    render(<Settings open onOpenChange={() => {}} />);
    const input = screen.getByRole("textbox") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Sara K." } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(window.localStorage.getItem("bp_who")).toBe("Sara K.");

    fireEvent.change(input, { target: { value: "bad<name>" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("alert").textContent).toMatch(/1 to 40/);
    expect(window.localStorage.getItem("bp_who")).toBe("Sara K.");
  });

  it("explains how Start works and toggles the theme", () => {
    render(<Settings open onOpenChange={() => {}} />);
    expect(screen.getByText(/What happens when a teammate clicks Start/)).toBeTruthy();
    expect(screen.getByText("Chrome opens your profile")).toBeTruthy();
    expect(screen.getByText("HONEST LIMITS")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Theme: Dark/ }));
    expect(toggleTheme).toHaveBeenCalled();
  });
});

describe("Header reservation chip (C-121)", () => {
  const reservedCell = (id: string, by: string | null) =>
    ({
      ...mk(id, "ready"),
      reservedBy: by,
      reservedAt: by ? new Date(Date.now() - 60_000).toISOString() : null,
    }) as unknown as PanelCell;
  const withCells = (...cells: PanelCell[]) => ({ ...STATE, cells: [...STATE.cells, ...cells] }) as unknown as PanelState;

  beforeEach(() => {
    u.unreserve.mockReset();
    u.unreserve.mockResolvedValue({ ok: true, result: "UNRESERVED" });
  });

  it("shows my reservations with the time left and hides when the poll no longer has them", () => {
    window.localStorage.setItem("bp_who", "Ali");
    h.panel = {
      ...h.panel,
      state: withCells(reservedCell("C-008", "Ali"), reservedCell("C-012", "Ali"), reservedCell("C-020", "Sara")),
    } as unknown as PanelContextValue;
    const { rerender } = render(<Header onSearch={() => {}} />);
    const text = screen.getByTestId("my-reservations").textContent ?? "";
    expect(text).toMatch(/^Reserved by you: C-008, C-012 \(\d:\d\d\) · Cancel$/);
    expect(text).not.toContain("C-020");

    h.panel = {
      ...h.panel,
      state: withCells(reservedCell("C-008", null), reservedCell("C-012", null), reservedCell("C-020", "Sara")),
    } as unknown as PanelContextValue;
    rerender(<Header onSearch={() => {}} />);
    expect(screen.queryByTestId("my-reservations")).toBeNull();
  });

  it("no chip when I have no reservation or no display name", () => {
    h.panel = { ...h.panel, state: withCells(reservedCell("C-020", "Sara")) } as unknown as PanelContextValue;
    render(<Header onSearch={() => {}} />);
    expect(screen.queryByTestId("my-reservations")).toBeNull();
    cleanup();
    window.localStorage.setItem("bp_who", "Ali");
    render(<Header onSearch={() => {}} />);
    expect(screen.queryByTestId("my-reservations")).toBeNull();
  });

  it("Cancel calls unreserve for each of my cells, then refresh; the freshness chip stays", async () => {
    window.localStorage.setItem("bp_who", "Ali");
    const refresh = vi.fn(() => Promise.resolve());
    h.panel = {
      ...h.panel,
      refresh,
      state: withCells(reservedCell("C-008", "Ali"), reservedCell("C-012", "Ali"), reservedCell("C-020", "Sara")),
    } as unknown as PanelContextValue;
    render(<Header onSearch={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel my reservations" }));
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(u.unreserve).toHaveBeenCalledTimes(2);
    expect(u.unreserve).toHaveBeenCalledWith("o/r", "C-008");
    expect(u.unreserve).toHaveBeenCalledWith("o/r", "C-012");
    expect(screen.getByText(/Live · \d+s/)).toBeTruthy();
    expect(refreshNow).not.toHaveBeenCalled();
  });
});
