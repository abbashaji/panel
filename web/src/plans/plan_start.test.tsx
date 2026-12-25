// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reserve } from "../core/api";
import { usePanel } from "../core/store";
import LaunchProvider from "../launch";
import { openUrl, startManyUrl, startUrl, syncUrl, transport } from "../launch/protocol";
import PlanRow from "./PlanRow";

vi.mock("../core/store", () => ({ usePanel: vi.fn() }));
vi.mock("../core/api", () => ({ reserve: vi.fn(), stewardCode: vi.fn(), clearFeedback: vi.fn() }));

const REPO = "demo/panel";
const plans = [
  { id: "W-001", intent: "I-001", state: "due", cells: [], merged: 0 },
  { id: "W-002", intent: "I-002", state: "writing", cells: [], merged: 0 },
];

describe("plan start", () => {
  let registered: { start?: (id: string) => void } = {};
  const panel = {
    repo: REPO,
    state: { cells: [], plans },
    toast: vi.fn(),
    launcher: { start: (id: string) => registered.start!(id) },
    registerLauncher: (part: typeof registered) => {
      registered = part;
      return () => {};
    },
  };
  let go: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    window.localStorage.clear();
    registered = {};
    vi.mocked(usePanel).mockReturnValue(panel as never);
    vi.mocked(reserve).mockReset();
    go = vi.spyOn(transport, "go").mockImplementation(() => {});
    vi.spyOn(transport, "watch").mockImplementation(() => {});
    render(
      <LaunchProvider>
        <PlanRow />
      </LaunchProvider>,
    );
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("offers Start only on a due plan", () => {
    expect(screen.getByRole("button", { name: "Start W-001" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Start W-002" })).toBeNull();
  });

  it("asks for a name, confirms, then opens the start link without reserving", async () => {
    fireEvent.click(screen.getByRole("button", { name: "Start W-001" }));
    fireEvent.change(await screen.findByLabelText("Display name"), { target: { value: "Ann" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    const open = await screen.findByRole("button", { name: "Open launcher" });
    const text = screen.getByRole("dialog").textContent!;
    expect(text).toContain("launcher version that knows plans");
    expect(text).not.toContain("reserved");
    expect(go).not.toHaveBeenCalled();
    fireEvent.click(open);
    await waitFor(() => expect(go).toHaveBeenCalledWith("blueprint://start?repo=demo%2Fpanel&cell=W-001&who=Ann"));
    expect(reserve).not.toHaveBeenCalled();
  });

  it("accepts plan ids in start and open links only", () => {
    expect(startUrl(REPO, "W-001", "Ann")).toContain("cell=W-001");
    expect(openUrl(REPO, "W-001")).toContain("cell=W-001");
    expect(() => startUrl(REPO, "X-001", "Ann")).toThrow();
    expect(() => startManyUrl(REPO, "Ann", ["W-001"])).toThrow();
    expect(() => syncUrl(REPO, ["W-001"])).toThrow();
  });
});
