// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PanelContextValue } from "../core/store";
import Inspector from "../inspector";
import Activity from "./ActivityPanel";

const h = vi.hoisted(() => ({ panel: {} as PanelContextValue }));
vi.mock("../core/store", () => ({ usePanel: () => h.panel }));
vi.mock("../inspector/ReleaseDialog", () => ({ default: () => null }));

const cell = {
  id: "C-032",
  title: "t",
  type: "normal",
  status: "running",
  critical: false,
  directDependents: 0,
  transitiveDependents: 0,
  sha: { lock: null, tip: null, merged: null },
  lease: null,
  attempts: 0,
  maxAttempts: 3,
  lastCommit: null,
  reservedBy: null,
  pr: null,
  allowedPaths: [],
  heals: 1,
};

h.panel = {
  state: {
    repo: "o/r",
    cells: [cell],
    healLog: [{ cell: "C-032", kind: "sync_main", at: "2026-11-04T10:00:00Z", note: "merged main into the branch" }],
  },
  selection: ["C-032"],
  launcher: { owner: () => null, open: () => {}, start: () => {} },
  select: () => {},
} as unknown as PanelContextValue;

afterEach(cleanup);

describe("heal log reaches the views", () => {
  it("shows the last heal note in the cell details", () => {
    render(<Inspector />);
    expect(screen.getByTestId("heal-note").textContent).toContain("merged main into the branch");
  });

  it("shows a heal row in Live activity", () => {
    render(<Activity />);
    expect(screen.getByRole("button", { name: /C-032 self-healed: sync main/ })).toBeTruthy();
  });
});
