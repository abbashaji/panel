import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { setMockMode } from "./api";
import { PanelProvider, usePanel } from "./store";
import { SIDEBAR_ORDER, countsOf } from "./status";
import { buildMockState } from "./mock";
import type { PanelState } from "./types";

// Overrides for the version watcher tests; when null the real (mock mode) api answers.
const h = vi.hoisted(() => ({
  getState: null as null | ((repo: string) => Promise<unknown>),
  getVersion: null as null | ((repo: string) => Promise<unknown>),
}));
vi.mock("./api", async (importOriginal) => {
  const a = await importOriginal<typeof import("./api")>();
  return {
    ...a,
    getState: (repo: string) => (h.getState ? h.getState(repo) : a.getState(repo)),
    getVersion: (repo: string) => (h.getVersion ? h.getVersion(repo) : a.getVersion(repo)),
  };
});

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={qc}>
      <PanelProvider>{children}</PanelProvider>
    </QueryClientProvider>
  );
}

describe("PanelProvider", () => {
  beforeEach(() => {
    setMockMode(true);
    window.localStorage.clear();
    window.localStorage.setItem("bp_repo", "demo/panel");
  });
  afterEach(() => setMockMode(false));

  it("loads the mock state and tracks selection, filters and view", async () => {
    const { result } = renderHook(() => usePanel(), { wrapper });
    await waitFor(() => expect(result.current.state).not.toBeNull());
    expect(result.current.state!.cells).toHaveLength(14);
    expect(result.current.needsLogin).toBe(false);

    act(() => result.current.select("C-004"));
    act(() => result.current.select("C-005", true));
    expect(result.current.selection).toEqual(["C-004", "C-005"]);
    act(() => result.current.clearSelection());
    expect(result.current.selection).toEqual([]);

    act(() => result.current.toggleStatusFilter("waiting"));
    expect(result.current.statusFilter).toEqual(["waiting"]);
    act(() => result.current.clearFilters());
    expect(result.current.statusFilter).toEqual([]);

    act(() => result.current.setView("table"));
    expect(result.current.view).toBe("table");
  });

  it("theme toggle sets data-theme on <html>", async () => {
    const { result } = renderHook(() => usePanel(), { wrapper });
    const before = result.current.theme;
    act(() => result.current.toggleTheme());
    expect(result.current.theme).not.toBe(before);
    expect(document.documentElement.dataset.theme).toBe(result.current.theme);
  });

  it("default launcher answers with a toast; a registered launcher replaces it", async () => {
    const { result } = renderHook(() => usePanel(), { wrapper });
    act(() => result.current.launcher.start("C-008"));
    expect(result.current.toasts.at(-1)?.msg).toMatch(/Launcher not installed/);

    const calls: string[] = [];
    let off = () => {};
    act(() => {
      off = result.current.registerLauncher({ start: (id) => void calls.push(id) });
    });
    act(() => result.current.launcher.start("C-008"));
    expect(calls).toEqual(["C-008"]);
    act(() => off());
    act(() => result.current.launcher.start("C-008"));
    expect(calls).toEqual(["C-008"]);
  });

  it("arrow-key move uses wave/id order", async () => {
    const { result } = renderHook(() => usePanel(), { wrapper });
    await waitFor(() => expect(result.current.state).not.toBeNull());
    act(() => result.current.moveSelection(1));
    expect(result.current.selection).toEqual(["C-000"]);
  });
});

describe("PanelProvider repo switching", () => {
  beforeEach(() => {
    setMockMode(true);
    window.localStorage.clear();
    window.localStorage.setItem("bp_repo", "demo/panel");
    window.history.replaceState(null, "", "/");
  });
  afterEach(() => setMockMode(false));

  it("includes the current repo in recentRepos on first load", () => {
    const { result } = renderHook(() => usePanel(), { wrapper });
    expect(result.current.recentRepos).toEqual(["demo/panel"]);
    expect(JSON.parse(window.localStorage.getItem("bp_repos")!)).toEqual(["demo/panel"]);
  });

  it("switchRepo accepts a valid repo, saves it, updates the URL and clears selection and filters", async () => {
    const { result } = renderHook(() => usePanel(), { wrapper });
    await waitFor(() => expect(result.current.state).not.toBeNull());
    act(() => result.current.select("C-004"));
    act(() => result.current.setSearch("api"));
    act(() => result.current.toggleStatusFilter("expired"));
    act(() => result.current.toggleHideMerged());

    let ok = false;
    act(() => {
      ok = result.current.switchRepo(" acme/web-app ");
    });
    expect(ok).toBe(true);
    expect(result.current.repo).toBe("acme/web-app");
    expect(result.current.recentRepos).toEqual(["acme/web-app", "demo/panel"]);
    expect(result.current.selection).toEqual([]);
    expect(result.current.search).toBe("");
    expect(result.current.statusFilter).toEqual([]);
    expect(result.current.hideMerged).toBe(false);
    expect(window.localStorage.getItem("bp_repo")).toBe("acme/web-app");
    expect(new URLSearchParams(window.location.search).get("repo")).toBe("acme/web-app");
  });

  it("switchRepo rejects invalid input and changes nothing", () => {
    const { result } = renderHook(() => usePanel(), { wrapper });
    for (const bad of ["", "nope", "a/b/c", "a b/c", "/c", "a/", `${"x".repeat(101)}/y`]) {
      let ok = true;
      act(() => {
        ok = result.current.switchRepo(bad);
      });
      expect(ok).toBe(false);
    }
    expect(result.current.repo).toBe("demo/panel");
    expect(result.current.recentRepos).toEqual(["demo/panel"]);
    expect(window.location.search).toBe("");
  });

  it("moves a reused repo to the front and caps recents at 8", () => {
    const { result } = renderHook(() => usePanel(), { wrapper });
    for (let i = 1; i <= 9; i++) act(() => void result.current.switchRepo(`o/r${i}`));
    expect(result.current.recentRepos).toHaveLength(8);
    expect(result.current.recentRepos[0]).toBe("o/r9");
    expect(result.current.recentRepos).not.toContain("demo/panel");
    act(() => void result.current.switchRepo("o/r5"));
    expect(result.current.recentRepos[0]).toBe("o/r5");
    expect(result.current.recentRepos).toHaveLength(8);
  });

  it("forgetRepo removes a repo from recents and storage", () => {
    const { result } = renderHook(() => usePanel(), { wrapper });
    act(() => void result.current.switchRepo("o/one"));
    act(() => result.current.forgetRepo("demo/panel"));
    expect(result.current.recentRepos).toEqual(["o/one"]);
    expect(JSON.parse(window.localStorage.getItem("bp_repos")!)).toEqual(["o/one"]);
  });
});

describe("PanelProvider version watcher and freshness", () => {
  const STATE = { repo: "demo/panel", project: "Demo", cells: [], bottleneck: null } as unknown;
  let stateCalls = 0;
  let versionCalls = 0;
  let version: number | null = 1;
  let visibility: "visible" | "hidden" = "visible";

  const makeWrapper = () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>
        <PanelProvider>{children}</PanelProvider>
      </QueryClientProvider>
    );
  };
  const tick = async (ms: number) => {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
      await vi.advanceTimersByTimeAsync(0);
    });
  };

  beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
    window.localStorage.setItem("bp_repo", "demo/panel");
    stateCalls = 0;
    versionCalls = 0;
    version = 1;
    visibility = "visible";
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
    h.getState = async () => {
      stateCalls++;
      return STATE;
    };
    h.getVersion = async () => {
      versionCalls++;
      return version === null ? null : { v: version, at: "2026-11-30T00:00:00Z" };
    };
  });
  afterEach(() => {
    cleanup();
    h.getState = null;
    h.getVersion = null;
    vi.useRealTimers();
  });

  it("a changed version refetches at once, after 1.5 s and after 4 s", async () => {
    renderHook(() => usePanel(), { wrapper: makeWrapper() });
    await tick(0);
    const c0 = stateCalls;
    expect(c0).toBe(1);
    expect(versionCalls).toBe(1);

    version = 2;
    await tick(2000); // the watcher asks and sees the change
    expect(stateCalls).toBe(c0 + 1);
    await tick(1500);
    expect(stateCalls).toBe(c0 + 2);
    await tick(2500);
    expect(stateCalls).toBe(c0 + 3);
  });

  it("an unchanged version does not refetch", async () => {
    renderHook(() => usePanel(), { wrapper: makeWrapper() });
    await tick(0);
    const c0 = stateCalls;
    await tick(6000);
    expect(versionCalls).toBeGreaterThanOrEqual(3);
    expect(stateCalls).toBe(c0);
  });

  it("a null version stops the watcher and leaves the 5 s poll", async () => {
    version = null;
    renderHook(() => usePanel(), { wrapper: makeWrapper() });
    await tick(0);
    expect(stateCalls).toBe(1);
    await tick(5000);
    expect(stateCalls).toBe(2);
    await tick(5000);
    expect(stateCalls).toBe(3);
    expect(versionCalls).toBe(1);
  });

  it("asks every 10 s while the page is hidden", async () => {
    visibility = "hidden";
    renderHook(() => usePanel(), { wrapper: makeWrapper() });
    await tick(0);
    expect(versionCalls).toBe(1);
    await tick(9000);
    expect(versionCalls).toBe(1);
    await tick(1000);
    expect(versionCalls).toBe(2);
  });

  it("window focus refetches and checks the version at once", async () => {
    renderHook(() => usePanel(), { wrapper: makeWrapper() });
    await tick(0);
    const s0 = stateCalls;
    const v0 = versionCalls;
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    await tick(0);
    expect(stateCalls).toBe(s0 + 1);
    expect(versionCalls).toBe(v0 + 1);
  });

  it("freshness goes live, slow, stale and back", async () => {
    version = null;
    const { result } = renderHook(() => usePanel(), { wrapper: makeWrapper() });
    await tick(0);
    expect(result.current.freshness.status).toBe("live");
    expect(result.current.freshness.stale).toBe(false);

    // the poll hangs, so the last good answer gets older
    let finish: (v: unknown) => void = () => {};
    h.getState = () => new Promise((r) => (finish = r));
    await tick(13000);
    expect(result.current.freshness.status).toBe("slow");
    await tick(20000);
    expect(result.current.freshness.status).toBe("stale");
    expect(result.current.freshness.stale).toBe(true);

    await act(async () => {
      finish(STATE);
    });
    await tick(1000);
    expect(result.current.freshness.status).toBe("live");
    expect(result.current.freshness.error).toBeNull();
  });

  it("a failed poll turns the chip stale with an error text, the next good poll clears it", async () => {
    version = null;
    const { result } = renderHook(() => usePanel(), { wrapper: makeWrapper() });
    await tick(0);
    h.getState = async () => {
      throw new Error("boom");
    };
    await tick(5000);
    expect(result.current.freshness.status).toBe("stale");
    expect(result.current.freshness.error).toBe("Cannot reach the panel service");

    h.getState = async () => STATE;
    await tick(5000);
    expect(result.current.freshness.status).toBe("live");
    expect(result.current.freshness.error).toBeNull();
  });

  it("a Worker-side stale answer shows slow with its reason", async () => {
    version = null;
    h.getState = async () => ({ ...(STATE as object), stale: { reason: "GitHub cache is behind", since: "2026-11-30T00:00:00Z" } });
    const { result } = renderHook(() => usePanel(), { wrapper: makeWrapper() });
    await tick(0);
    expect(result.current.freshness.status).toBe("slow");
    expect(result.current.freshness.error).toBe("GitHub cache is behind");
  });

  it("refreshNow refetches the state and resolves", async () => {
    version = null;
    const { result } = renderHook(() => usePanel(), { wrapper: makeWrapper() });
    await tick(0);
    const s0 = stateCalls;
    await act(async () => {
      await result.current.refreshNow();
    });
    expect(stateCalls).toBe(s0 + 1);
  });
});

describe("status filter pruning", () => {
  beforeEach(() => {
    setMockMode(true);
    window.localStorage.clear();
    window.localStorage.setItem("bp_repo", "demo/panel");
  });
  afterEach(() => {
    h.getState = null;
    setMockMode(false);
  });

  it("drops a filter whose count reached 0, keeps filters that are still above 0", async () => {
    const full = buildMockState() as PanelState;
    const counts = countsOf(full.cells);
    expect(counts.waiting).toBeGreaterThan(0);
    const other = SIDEBAR_ORDER.find((s) => s !== "waiting" && counts[s] > 0);
    if (!other) throw new Error("mock state needs a second status");
    h.getState = async () => full;
    const { result } = renderHook(() => usePanel(), { wrapper });
    await waitFor(() => expect(result.current.state).not.toBeNull());
    act(() => result.current.toggleStatusFilter("waiting"));
    act(() => result.current.toggleStatusFilter(other));
    expect(result.current.statusFilter).toEqual(["waiting", other]);

    // a refetch where no cell is waiting any more
    const reduced: PanelState = { ...full, cells: full.cells.filter((c) => c.status !== "waiting") };
    h.getState = async () => reduced;
    await act(async () => {
      await result.current.refresh();
    });
    await waitFor(() => expect(result.current.statusFilter).toEqual([other]));
  });

  it("keeps filters while the state is still loading", () => {
    h.getState = () => new Promise(() => {});
    const { result } = renderHook(() => usePanel(), { wrapper });
    expect(result.current.state).toBeNull();
    act(() => result.current.toggleStatusFilter("waiting"));
    expect(result.current.statusFilter).toEqual(["waiting"]);
  });
});
