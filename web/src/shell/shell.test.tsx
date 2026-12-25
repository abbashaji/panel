// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PanelContextValue } from "../core/store";
import type { PanelCell, PanelState } from "../core/types";
import TableView, { TimelineView } from "../table";
import { sortCells } from "../table/sort";
import { filterCells } from "./filter";
import Shell from "./index";
import Sidebar from "./Sidebar";

const h = vi.hoisted(() => ({ panel: {} as PanelContextValue }));
vi.mock("../core/store", () => ({ usePanel: () => h.panel }));

const fns = {
  select: vi.fn(),
  toggleStatusFilter: vi.fn(),
  setSearch: vi.fn(),
  clearFilters: vi.fn(),
  setView: vi.fn(),
  toggleTheme: vi.fn(),
  refresh: vi.fn(),
  toggleCriticalOnly: vi.fn(),
  toggleHideMerged: vi.fn(),
};

function cell(id: string, title: string, status: PanelCell["status"], wave: number, attempts: number, over: Partial<PanelCell> = {}): PanelCell {
  return {
    id,
    title,
    type: "normal",
    priority: 0,
    status,
    critical: false,
    wave,
    depends: [],
    blockedBy: [],
    directDependents: 0,
    transitiveDependents: 0,
    sha: { lock: null, tip: null, merged: null },
    lease: null,
    attempts,
    maxAttempts: 3,
    lastCommit: null,
    reservedBy: null,
    pr: null,
    allowedPaths: [],
    provides: [],
    inputs: [],
    ...over,
  };
}

const CELLS: PanelCell[] = [
  cell("C-001", "Parser core", "done", 0, 1),
  cell("C-002", "Parser errors", "ready", 1, 0),
  cell("C-003", "Graph layout", "running", 1, 2, { lease: { minutesLeft: 30, expiredMinutesAgo: null, ci: false } }),
  cell("C-004", "Table polish", "waiting", 2, 0, { blockedBy: ["C-002"] }),
];

const STATE: PanelState = {
  repo: "o/r",
  project: "Demo",
  mainSha: "abcdef1234",
  generatedAt: "2026-11-04T00:00:00Z",
  counts: { done: 1, running: 1, ready: 1, waiting: 1, expired: 0, needs_human: 0, needs_split: 0 },
  cells: CELLS,
  bottleneck: { id: "C-002", blocks: 1 },
};

function makePanel(over: Partial<PanelContextValue> = {}): PanelContextValue {
  return {
    repo: "o/r",
    state: STATE,
    search: "",
    statusFilter: [],
    selection: [],
    view: "table",
    theme: "dark",
    criticalOnly: false,
    hideMerged: false,
    lastUpdated: null,
    ...fns,
    ...over,
  } as unknown as PanelContextValue;
}

const ids = () =>
  screen
    .getAllByRole("row")
    .slice(1)
    .map((r) => (r as HTMLTableRowElement).cells[0]?.textContent);

beforeEach(() => {
  Object.values(fns).forEach((f) => f.mockClear());
  h.panel = makePanel();
});
afterEach(cleanup);

describe("filters", () => {
  it("filterCells applies status set and search together", () => {
    expect(filterCells(CELLS, "", []).length).toBe(4);
    expect(filterCells(CELLS, "parser", []).map((c) => c.id)).toEqual(["C-001", "C-002"]);
    expect(filterCells(CELLS, "parser", ["ready"]).map((c) => c.id)).toEqual(["C-002"]);
    expect(filterCells(CELLS, "c-003", []).map((c) => c.id)).toEqual(["C-003"]);
  });

  it("sidebar shows status counts and toggles a filter", () => {
    h.panel = makePanel({ statusFilter: ["ready"] });
    render(<Sidebar />);
    const ready = screen.getByRole("button", { name: /^Ready/ });
    expect(ready.textContent).toMatch(/Ready\s*1$/);
    expect(ready.getAttribute("aria-pressed")).toBe("true");
    // statuses with no cells are not listed (the mockup lists only what exists)
    expect(screen.queryByRole("button", { name: /Lease expired/ })).toBeNull();
    expect(screen.getByRole("button", { name: /^Merged/ }).textContent).toMatch(/Merged\s*1$/);
    fireEvent.click(screen.getByRole("button", { name: /^Running/ }));
    expect(fns.toggleStatusFilter).toHaveBeenCalledWith("running");
  });

  it("a status row disappears at 0 even while it is the active filter; other filters remain", () => {
    h.panel = makePanel({ statusFilter: ["expired", "ready"] });
    render(<Sidebar />);
    expect(screen.queryByRole("button", { name: /Lease expired/ })).toBeNull();
    expect(screen.getByRole("button", { name: /^Ready/ }).getAttribute("aria-pressed")).toBe("true");
  });

  it("counts follow an optimistic patch of the cells, not the Worker counts object", () => {
    const patched: PanelState = { ...STATE, cells: CELLS.map((c) => (c.id === "C-002" ? { ...c, status: "running" as const } : c)) };
    h.panel = makePanel({ state: patched });
    render(<Sidebar />);
    expect(screen.queryByRole("button", { name: /^Ready/ })).toBeNull();
    expect(screen.getByRole("button", { name: /^Running/ }).textContent).toMatch(/Running\s*2$/);
  });

  it("superseded cells are not counted and an empty list says No cells", () => {
    h.panel = makePanel({ state: { ...STATE, cells: CELLS.map((c) => ({ ...c, supersededBy: ["C-099"] })) } });
    render(<Sidebar />);
    expect(screen.getByText("No cells")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Merged/ })).toBeNull();
  });

  it("sidebar nav switches the view and opens settings", () => {
    const onSettings = vi.fn();
    render(<Sidebar onSettings={onSettings} />);
    fireEvent.click(screen.getByRole("button", { name: "Table" }));
    expect(fns.setView).toHaveBeenCalledWith("table");
    fireEvent.click(screen.getByRole("button", { name: "Timeline" }));
    expect(fns.setView).toHaveBeenCalledWith("timeline");
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(onSettings).toHaveBeenCalled();
  });

  it("sidebar filter checkboxes are bound to the store", () => {
    h.panel = makePanel({ criticalOnly: true });
    render(<Sidebar />);
    const crit = screen.getByRole("checkbox", { name: "Critical path only" }) as HTMLInputElement;
    const merged = screen.getByRole("checkbox", { name: "Hide merged" }) as HTMLInputElement;
    expect(crit.checked).toBe(true);
    expect(merged.checked).toBe(false);
    fireEvent.click(crit);
    expect(fns.toggleCriticalOnly).toHaveBeenCalled();
    fireEvent.click(merged);
    expect(fns.toggleHideMerged).toHaveBeenCalled();
  });
});

describe("search palette", () => {
  it("Ctrl+K opens it and Enter selects the matching cell", () => {
    render(
      <Shell>
        <div />
      </Shell>,
    );
    expect(screen.queryByRole("combobox")).toBeNull();
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "errors" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(fns.select).toHaveBeenCalledWith("C-002");
  });
});

describe("table", () => {
  it("sorts by a column and flips direction", () => {
    render(<TableView />);
    expect(ids()).toEqual(["C-001", "C-002", "C-003", "C-004"]);
    fireEvent.click(screen.getByRole("button", { name: /Attempts/ }));
    expect(ids()).toEqual(["C-002", "C-004", "C-001", "C-003"]);
    fireEvent.click(screen.getByRole("button", { name: /Attempts/ }));
    expect(ids()).toEqual(["C-003", "C-001", "C-002", "C-004"]);
  });

  it("sortCells orders by status urgency", () => {
    expect(sortCells(CELLS, "status", "asc").map((c) => c.id)).toEqual(["C-002", "C-003", "C-004", "C-001"]);
  });

  it("honours the shared status filter and search", () => {
    h.panel = makePanel({ statusFilter: ["ready"] });
    const first = render(<TableView />);
    expect(ids()).toEqual(["C-002"]);
    first.unmount();
    h.panel = makePanel({ search: "graph" });
    render(<TableView />);
    expect(ids()).toEqual(["C-003"]);
  });

  it("clicking a row selects it", () => {
    render(<TableView />);
    const row = screen.getAllByRole("row")[2];
    if (!row) throw new Error("row missing");
    fireEvent.click(row);
    expect(fns.select).toHaveBeenCalledWith("C-002", false);
  });
});

describe("timeline", () => {
  it("groups cells by wave", () => {
    render(<TimelineView />);
    const wave1 = screen.getByRole("region", { name: /^(Wave|Step) 1$/ });
    expect(wave1.textContent).toContain("C-002");
    expect(wave1.textContent).toContain("C-003");
    expect(wave1.textContent).not.toContain("C-004");
  });
});
