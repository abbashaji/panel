// Every shared filter applies to the Table and to the Timeline.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { setMockMode } from "../core/api";
import { resetMock } from "../core/mock";
import { PanelProvider, usePanel, type PanelContextValue } from "../core/store";
import type { PanelCell } from "../core/types";
import TableView, { TimelineView } from "./index";

let panel: PanelContextValue;
function Probe() {
  panel = usePanel();
  return null;
}

const VIEWS = [
  { name: "Table", View: TableView, ids: "tbody tr td:first-child" },
  { name: "Timeline", View: TimelineView, ids: "li button > span:first-child > .mono" },
];

const FILTERS: { name: string; apply: () => void; keep: (c: PanelCell) => boolean }[] = [
  { name: "search", apply: () => panel.setSearch("launcher"), keep: (c) => c.title.toLowerCase().includes("launcher") },
  { name: "status", apply: () => panel.toggleStatusFilter("waiting"), keep: (c) => c.status === "waiting" },
  { name: "Critical path only", apply: () => panel.toggleCriticalOnly(), keep: (c) => c.critical },
  { name: "Hide merged", apply: () => panel.toggleHideMerged(), keep: (c) => c.status !== "done" },
];

describe.each(VIEWS)("$name filters", ({ View, ids }) => {
  beforeEach(() => {
    setMockMode(true);
    resetMock();
    window.localStorage.clear();
    window.localStorage.setItem("bp_repo", "demo/panel");
  });
  afterEach(() => {
    cleanup();
    setMockMode(false);
  });

  async function mount() {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(
      <QueryClientProvider client={qc}>
        <PanelProvider>
          <Probe />
          <View />
        </PanelProvider>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getAllByText("C-004").length).toBeGreaterThan(0));
    return () => [...container.querySelectorAll(ids)].map((el) => el.textContent ?? "").sort();
  }

  it.each(FILTERS)("honours $name", async ({ apply, keep }) => {
    const shown = await mount();
    const cells = panel.state!.cells;
    const expected = cells.filter(keep).map((c) => c.id).sort();
    expect(expected.length).toBeGreaterThan(0);
    expect(expected.length).toBeLessThan(cells.length);
    act(apply);
    expect(shown()).toEqual(expected);
  });

  it("offers Clear filters when nothing matches", async () => {
    const shown = await mount();
    const all = shown();
    act(() => {
      panel.toggleCriticalOnly();
      panel.toggleHideMerged();
      panel.setSearch("no such cell");
    });
    expect(screen.getByText("No cells match the filters.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(shown()).toEqual(all);
  });
});
