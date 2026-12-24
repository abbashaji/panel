// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../App";

type Part = { requestRelease?: (id: string) => void };
type Kids = { children?: ReactNode };

const h = vi.hoisted(() => ({ ctx: {} as Record<string, unknown> }));
vi.mock("../core/store", () => ({ usePanel: () => h.ctx, PanelProvider: ({ children }: Kids) => children }));
vi.mock("../core/ToastHost", () => ({ ToastHost: () => null }));
// a shell that drops `aside`: the inspector is hidden and never rendered
vi.mock("../shell/index", () => ({ default: ({ children }: Kids) => children }));
vi.mock("../launch/index", () => ({ default: ({ children }: Kids) => children }));
vi.mock("../graph/index", () => ({ default: () => null }));
vi.mock("../table/index", () => ({ default: () => null, TimelineView: () => null }));

afterEach(cleanup);

describe("ReleaseHost", () => {
  it("opens the confirm dialog from requestRelease while the inspector is hidden", () => {
    const actions: Part = {};
    h.ctx = {
      repo: "o/r",
      needsLogin: false,
      view: "graph",
      loading: false,
      error: null,
      state: { repo: "o/r", project: "p", counts: {}, cells: [] },
      selection: [],
      toast: vi.fn(),
      refresh: vi.fn(),
      registerActions: (part: Part) => {
        Object.assign(actions, part);
        return () => {};
      },
    };
    render(<App />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("region", { name: "Inspector" })).toBeNull();
    expect(actions.requestRelease).toBeDefined();
    act(() => actions.requestRelease!("C-006"));
    expect(screen.getByRole("dialog").textContent).toContain("Release C-006?");
  });
});
