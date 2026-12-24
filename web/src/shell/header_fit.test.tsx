// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PanelContextValue } from "../core/store";
import Header from "./Header";

const h = vi.hoisted(() => ({ panel: {} as PanelContextValue }));
vi.mock("../core/store", () => ({ usePanel: () => h.panel }));

const REPO = "some-long-organisation/some-long-repository";

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem("bp_who", "Ali Work");
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("offline"))));
  h.panel = {
    repo: REPO,
    state: {
      repo: REPO,
      cells: [{ id: "C-001", title: "C-001", status: "ready", lastCommit: null }],
      steward: { status: "expired", holder: null, minutesLeft: null, expiredMinutesAgo: 12, problems: 2 },
      proposals: [{ wave: "W-001", title: "W", status: "proposed", treeSha: "abc", cells: [] }],
    },
    lastUpdated: Date.now() - 5000,
    freshness: { status: "live", ageSec: 5, error: null, stale: false },
    launcher: { startSteward: vi.fn(), copySteward: vi.fn() },
  } as unknown as PanelContextValue;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const has = (el: Element | null, ...classes: string[]) => {
  for (const c of classes) expect(el?.classList.contains(c), c).toBe(true);
};

describe("Header fit", () => {
  it("keeps every control reachable by its accessible name", () => {
    render(<Header onSearch={() => {}} />);
    for (const name of ["Resume steward", "Copy prompt", "Release", "Inbox", "Proposals (1)", "Run ready (1)", "Search cells"]) {
      expect(screen.getByRole("button", { name })).toBeTruthy();
    }
    expect(screen.getByRole("button", { name: /Live · 5s/ })).toBeTruthy();
  });

  it("keeps the repository switcher readable, with the full name as title", () => {
    render(<Header onSearch={() => {}} />);
    const repo = screen.getByRole("button", { name: new RegExp(`${REPO} · main`) });
    has(repo, "min-w-[140px]");
    expect(repo.getAttribute("title")).toBe(`${REPO} · main`);
  });

  it("hides secondary content by viewport width", () => {
    render(<Header onSearch={() => {}} />);
    has(screen.getByRole("img", { name: /merged/ }), "hidden", "min-[2200px]:flex");
    has(screen.getByText("Search cells"), "hidden", "min-[2000px]:inline");
    has(screen.getByText("Ali Work"), "sr-only", "min-[1850px]:not-sr-only");
    has(screen.getByText(/Live · 5s/), "sr-only", "min-[1750px]:not-sr-only");
    has(screen.getByText("Steward expired 12m ago"), "sr-only", "min-[1650px]:not-sr-only");
    has(screen.getByText("2 problems"), "sr-only", "min-[1650px]:not-sr-only");
    expect(screen.getByText("0 / 1 merged")).toBeTruthy();
  });
});
