// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PanelContextValue } from "../core/store";
import Header from "./Header";

const h = vi.hoisted(() => ({ panel: {} as PanelContextValue }));
vi.mock("../core/store", () => ({ usePanel: () => h.panel }));

const proposal = {
  wave: "wave-b",
  title: "Wave B",
  final: false,
  status: "proposed",
  treeSha: "sha123",
  cells: [{ id: "C-200", title: "Build thing", after: [], outputs: [], allowedPaths: [], commands: [] }],
};

function mount(proposals: unknown[]) {
  h.panel = {
    repo: "o/r",
    state: { repo: "o/r", cells: [], counts: {}, proposals },
    lastUpdated: null,
  } as unknown as PanelContextValue;
  render(<Header onSearch={() => {}} />);
}

afterEach(cleanup);

describe("header dock", () => {
  it("renders Inbox and Proposals with the proposed count", () => {
    mount([proposal]);
    expect(screen.getByRole("button", { name: "Inbox" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Proposals (1)" })).toBeTruthy();
  });

  it("has no Proposals button without proposals", () => {
    mount([]);
    expect(screen.queryByRole("button", { name: /^Proposals/ })).toBeNull();
  });

  it("opens the proposed cells with the Publish button", () => {
    mount([proposal]);
    fireEvent.click(screen.getByRole("button", { name: "Proposals (1)" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByText("C-200")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Publish" })).toBeTruthy();
  });

  it("App floats nothing over the graph", () => {
    const app = readFileSync(resolve(process.cwd(), "src/App.tsx"), "utf8");
    expect(app).not.toMatch(/\babsolute\b|\bz-20\b/);
  });
});
