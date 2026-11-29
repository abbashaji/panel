// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reserve, stewardCode } from "../core/api";
import { usePanel } from "../core/store";
import LaunchProvider from "./index";
import OwnerKeyDialog from "./OwnerKeyDialog";
import RunReadyDialog from "./RunReadyDialog";
import { openUrl, startManyUrl, startUrl, stewardUrl, syncUrl, transport } from "./protocol";

vi.mock("../core/store", () => ({ usePanel: vi.fn() }));
vi.mock("../core/api", () => ({ reserve: vi.fn(), stewardCode: vi.fn() }));

const REPO = "abbashaji/panel";
const KEY = "s3cret-admin-key";
const CODE = "fakeStewardCode0123456789";
const SYNC_ALL = `blueprint://sync?repo=abbashaji%2Fpanel&merged=C-001`;

describe("protocol builders", () => {
  it("build encoded URLs from valid input", () => {
    expect(startUrl(REPO, "C-010", "Ann B")).toBe("blueprint://start?repo=abbashaji%2Fpanel&cell=C-010&who=Ann%20B");
    expect(openUrl(REPO, "C-010")).toBe("blueprint://open?repo=abbashaji%2Fpanel&cell=C-010");
    expect(syncUrl(REPO, ["C-002", "C-001"])).toBe("blueprint://sync?repo=abbashaji%2Fpanel&merged=C-002,C-001");
  });

  it("refuse bad input", () => {
    for (const repo of ["", "x", "a b/c", "a/b/c", "a/b&x=1", "a/b\n"]) {
      expect(() => openUrl(repo, "C-001")).toThrow();
    }
    for (const cell of ["", "C-1", "c-001", "C-123456", "C-001&who=x", "C-001\n"]) {
      expect(() => openUrl(REPO, cell)).toThrow();
    }
    for (const who of ["", "a&b", "a=b", "x".repeat(41), "x\ny", "<b>"]) {
      expect(() => startUrl(REPO, "C-001", who)).toThrow();
    }
  });

  it("sync keeps only valid, unique ids and stays under 400 characters", () => {
    expect(syncUrl(REPO, ["C-001", "bad", "C-001", "C-1", "C-002&x"])).toBe("blueprint://sync?repo=abbashaji%2Fpanel&merged=C-001");
    expect(() => syncUrl(REPO, ["nope"])).toThrow();
    expect(() => syncUrl("bad repo", ["C-001"])).toThrow();
    const many = Array.from({ length: 200 }, (_, i) => `C-${String(i + 1).padStart(3, "0")}`);
    const url = syncUrl(REPO, many);
    expect(url.length).toBeLessThanOrEqual(400);
    for (const id of url.split("merged=")[1]!.split(",")) expect(id).toMatch(/^C-\d{3,5}$/);
  });
});

describe("startManyUrl", () => {
  it("builds the startmany link from valid input", () => {
    expect(startManyUrl(REPO, "Ann B", ["C-010", "C-011"])).toBe(
      "blueprint://startmany?repo=abbashaji%2Fpanel&who=Ann%20B&cells=C-010,C-011",
    );
    const twelve = Array.from({ length: 12 }, (_, i) => `C-${String(i + 1).padStart(3, "0")}`);
    expect(startManyUrl(REPO, "Ann", twelve).endsWith(`cells=${twelve.join(",")}`)).toBe(true);
  });

  it("refuses bad input", () => {
    expect(() => startManyUrl(REPO, "Ann", [])).toThrow();
    const thirteen = Array.from({ length: 13 }, (_, i) => `C-${String(i + 1).padStart(3, "0")}`);
    expect(() => startManyUrl(REPO, "Ann", thirteen)).toThrow();
    expect(() => startManyUrl(REPO, "Ann", ["C-001", "C-001"])).toThrow();
    expect(() => startManyUrl(REPO, "Ann", ["C-001", "C-1"])).toThrow();
    expect(() => startManyUrl(REPO, "Ann", ["C-001&x=1"])).toThrow();
    expect(() => startManyUrl("bad repo", "Ann", ["C-001"])).toThrow();
    expect(() => startManyUrl(REPO, "a&b", ["C-001"])).toThrow();
    expect(() => startManyUrl(REPO, "", ["C-001"])).toThrow();
  });

  it("refuses a link over 400 characters", () => {
    const repo = `${"a".repeat(100)}/${"b".repeat(100)}`;
    const ids = Array.from({ length: 12 }, (_, i) => `C-${String(i + 1).padStart(5, "0")}`);
    expect(() => startManyUrl(repo, " ".repeat(40), ids)).toThrow(/too long/);
  });
});

describe("RunReadyDialog", () => {
  const cell = (id: string, status: string) => ({ id, title: `Title ${id}`, status }) as never;
  const cells = [cell("C-001", "done"), cell("C-010", "ready"), cell("C-011", "running"), cell("C-012", "ready"), cell("C-013", "expired"), cell("C-014", "ready")];
  afterEach(cleanup);

  it("lists only ready cells, all ticked, with a counter and the profile hint", () => {
    render(<RunReadyDialog open onOpenChange={() => {}} cells={cells} onRun={() => {}} />);
    for (const id of ["C-010", "C-012", "C-014"]) expect(screen.getByText(id)).toBeTruthy();
    for (const id of ["C-001", "C-011", "C-013"]) expect(screen.queryByText(id)).toBeNull();
    const boxes = screen.getAllByRole("checkbox") as HTMLInputElement[];
    expect(boxes).toHaveLength(3);
    expect(boxes.every((b) => b.checked)).toBe(true);
    expect(screen.getByText("3 selected")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Run 3 cells" })).toBeTruthy();
    expect(screen.getByText(/next window lets you pick the browser profiles/)).toBeTruthy();
  });

  it("None and Select all change the selection", () => {
    render(<RunReadyDialog open onOpenChange={() => {}} cells={cells} onRun={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "None" }));
    expect(screen.getByText("0 selected")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Run 0 cells" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Select all" }));
    expect(screen.getByText("3 selected")).toBeTruthy();
  });

  it("Run passes only the ticked cells and closes the dialog", () => {
    const onRun = vi.fn();
    const onOpenChange = vi.fn();
    render(<RunReadyDialog open onOpenChange={onOpenChange} cells={cells} onRun={onRun} />);
    fireEvent.click(screen.getByRole("checkbox", { name: /C-012/ }));
    expect(screen.getByText("2 selected")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Run 2 cells" }));
    expect(onRun).toHaveBeenCalledWith(["C-010", "C-014"]);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("ticks at most 12 cells", () => {
    const many = Array.from({ length: 14 }, (_, i) => cell(`C-${String(i + 1).padStart(3, "0")}`, "ready"));
    render(<RunReadyDialog open onOpenChange={() => {}} cells={many} onRun={() => {}} />);
    expect(screen.getByText("12 selected")).toBeTruthy();
    const boxes = screen.getAllByRole("checkbox") as HTMLInputElement[];
    expect(boxes.filter((b) => b.checked)).toHaveLength(12);
    expect(boxes.filter((b) => b.disabled)).toHaveLength(2);
  });
});

describe("transport.watch", () => {
  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
  });

  it("reports a missing launcher only when the page stayed visible", () => {
    vi.useFakeTimers();
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    const stayed = vi.fn();
    transport.watch(stayed, 2000);
    vi.advanceTimersByTime(2000);
    expect(stayed).toHaveBeenCalledTimes(1);

    const left = vi.fn();
    transport.watch(left, 2000);
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(2000);
    expect(left).not.toHaveBeenCalled();
  });
});

describe("LaunchProvider", () => {
  const toast = vi.fn();
  let registered: {
    start?: (id: string) => void;
    startMany?: (ids: string[]) => void;
    open?: (id: string) => void;
    owner?: (id: string) => string | null;
  } = {};
  const state = {
    cells: [
      { id: "C-001", status: "done", reservedBy: null },
      { id: "C-010", status: "ready", reservedBy: null },
      { id: "C-011", status: "running", reservedBy: "Bob" },
      { id: "C-012", status: "expired", reservedBy: "Cy" },
    ],
  };
  const panel = {
    repo: REPO,
    state,
    toast,
    registerLauncher: (part: typeof registered) => {
      registered = part;
      return () => {};
    },
  };
  let go: ReturnType<typeof vi.spyOn>;
  let silent: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    window.localStorage.clear();
    toast.mockReset();
    registered = {};
    vi.mocked(usePanel).mockReturnValue(panel as never);
    vi.mocked(reserve).mockReset();
    go = vi.spyOn(transport, "go").mockImplementation(() => {});
    silent = vi.spyOn(transport, "silent").mockImplementation(() => {});
    vi.spyOn(transport, "watch").mockImplementation(() => {});
    render(
      <LaunchProvider>
        <div>child</div>
      </LaunchProvider>,
    );
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("registers the hooks and sends merged ids only", () => {
    expect(registered.start).toBeTypeOf("function");
    expect(registered.open).toBeTypeOf("function");
    expect(silent).toHaveBeenCalledWith(SYNC_ALL);
  });

  it("shows the confirm dialog first; Open launcher reserves once, then fires one link", async () => {
    window.localStorage.setItem("bp_who", "Ann");
    vi.mocked(reserve).mockResolvedValue({ status: "reserved", detail: "ok" });
    registered.start!("C-010");
    await screen.findByRole("dialog");
    expect(screen.getByText(/will be reserved for Ann for 3 minutes/)).toBeTruthy();
    expect(reserve).not.toHaveBeenCalled();
    expect(go).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Open launcher" }));
    await waitFor(() => expect(go).toHaveBeenCalledTimes(1));
    expect(reserve).toHaveBeenCalledTimes(1);
    expect(reserve).toHaveBeenCalledWith(REPO, "C-010", "Ann");
    expect(go).toHaveBeenCalledWith("blueprint://start?repo=abbashaji%2Fpanel&cell=C-010&who=Ann");
    expect(registered.owner!("C-010")).toBe("Ann");
  });

  it("Cancel in the confirm dialog makes no reserve call and opens nothing", async () => {
    window.localStorage.setItem("bp_who", "Ann");
    vi.mocked(reserve).mockResolvedValue({ status: "reserved", detail: "ok" });
    registered.start!("C-010");
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(reserve).not.toHaveBeenCalled();
    expect(go).not.toHaveBeenCalled();
  });

  it("taken: shows a toast and does not navigate", async () => {
    window.localStorage.setItem("bp_who", "Ann");
    vi.mocked(reserve).mockResolvedValue({ status: "taken", detail: "Held by Bob" });
    registered.start!("C-010");
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Open launcher" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Held by Bob", "error"));
    expect(reserve).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(go).not.toHaveBeenCalled();
  });

  it("not_ready: shows a toast and does not navigate", async () => {
    window.localStorage.setItem("bp_who", "Ann");
    vi.mocked(reserve).mockResolvedValue({ status: "not_ready", detail: "Not ready" });
    registered.start!("C-010");
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Open launcher" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Not ready", "info"));
    expect(go).not.toHaveBeenCalled();
  });

  it("asks for a name first when none is saved", async () => {
    vi.mocked(reserve).mockResolvedValue({ status: "reserved", detail: "ok" });
    registered.start!("C-010");
    const input = await screen.findByLabelText("Display name");
    fireEvent.change(input, { target: { value: "a&b" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(reserve).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "Ann" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await screen.findByRole("button", { name: "Open launcher" });
    expect(reserve).not.toHaveBeenCalled();
    expect(window.localStorage.getItem("bp_who")).toBe("Ann");
    fireEvent.click(screen.getByRole("button", { name: "Open launcher" }));
    await waitFor(() => expect(reserve).toHaveBeenCalledWith(REPO, "C-010", "Ann"));
  });

  it("open works for any teammate on running and expired cells, but not on merged cells", () => {
    expect(registered.owner!("C-011")).toBe("Bob");
    registered.open!("C-011");
    expect(go).toHaveBeenCalledWith("blueprint://open?repo=abbashaji%2Fpanel&cell=C-011");

    go.mockClear();
    registered.open!("C-012");
    expect(go).toHaveBeenCalledWith("blueprint://open?repo=abbashaji%2Fpanel&cell=C-012");

    go.mockClear();
    registered.open!("C-001");
    expect(go).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith("C-001 is merged; there is no chat to open.", "info");
  });

  it("never shows the owner-only toast", () => {
    registered.open!("C-011");
    registered.open!("C-012");
    registered.open!("C-010");
    for (const call of toast.mock.calls) expect(String(call[0])).not.toContain("Only the person");
  });

  it("startMany reserves one after another, drops failures and links only the reserved cells", async () => {
    window.localStorage.setItem("bp_who", "Ann");
    vi.mocked(reserve).mockImplementation(async (_repo: string, id: string) => {
      if (id === "C-013") return { status: "taken", detail: "Held by Bob" };
      if (id === "C-014") throw new Error("boom");
      return { status: "reserved", detail: "ok" };
    });
    registered.startMany!(["C-010", "C-013", "C-014", "C-015"]);
    await waitFor(() => expect(go).toHaveBeenCalledTimes(1));
    expect(vi.mocked(reserve).mock.calls.map((c) => c[1])).toEqual(["C-010", "C-013", "C-014", "C-015"]);
    expect(go).toHaveBeenCalledWith("blueprint://startmany?repo=abbashaji%2Fpanel&who=Ann&cells=C-010,C-015");
    const said = toast.mock.calls.map((c) => String(c[0])).find((m) => m.includes("C-013"))!;
    expect(said).toContain("C-013 (taken)");
    expect(said).toContain("C-014 (error)");
    expect(said).not.toContain("C-010");
    expect(said).not.toContain("C-015");
    expect(registered.owner!("C-010")).toBe("Ann");
  });

  it("startMany shows the launcher missing hint when the page stays visible", async () => {
    window.localStorage.setItem("bp_who", "Ann");
    vi.mocked(reserve).mockResolvedValue({ status: "reserved", detail: "ok" });
    registered.startMany!(["C-010"]);
    await waitFor(() => expect(go).toHaveBeenCalledTimes(1));
    expect(transport.watch).toHaveBeenCalledTimes(1);
    vi.mocked(transport.watch).mock.calls[0]![0]();
    expect(toast).toHaveBeenCalledWith(expect.stringContaining("Install the launcher"), "info");
  });

  it("startMany opens nothing when every reserve fails", async () => {
    window.localStorage.setItem("bp_who", "Ann");
    vi.mocked(reserve).mockResolvedValue({ status: "taken", detail: "Held by Bob" });
    registered.startMany!(["C-010", "C-012"]);
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Not started: C-010 (taken), C-012 (taken)", "error"));
    expect(go).not.toHaveBeenCalled();
  });

  it("startMany asks for a name first when none is saved", async () => {
    vi.mocked(reserve).mockResolvedValue({ status: "reserved", detail: "ok" });
    registered.startMany!(["C-010", "C-012"]);
    const input = await screen.findByLabelText("Display name");
    expect(reserve).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "Ann" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(go).toHaveBeenCalledTimes(1));
    expect(go).toHaveBeenCalledWith("blueprint://startmany?repo=abbashaji%2Fpanel&who=Ann&cells=C-010,C-012");
    expect(window.localStorage.getItem("bp_who")).toBe("Ann");
  });

  it("startMany refuses more than 12 cells and reserves nothing", () => {
    window.localStorage.setItem("bp_who", "Ann");
    registered.startMany!(Array.from({ length: 13 }, (_, i) => `C-${String(i + 1).padStart(3, "0")}`));
    expect(toast).toHaveBeenCalledWith("Run at most 12 cells at once.", "error");
    expect(reserve).not.toHaveBeenCalled();
  });
});

describe("LaunchProvider refreshes after every start path", () => {
  const toast = vi.fn();
  const refreshAfterAction = vi.fn();
  const refresh = vi.fn();
  let registered: {
    start?: (id: string) => void;
    startMany?: (ids: string[]) => void;
    open?: (id: string) => void;
  } = {};
  const state = {
    cells: [
      { id: "C-001", status: "done", reservedBy: null },
      { id: "C-010", status: "ready", reservedBy: null },
      { id: "C-011", status: "running", reservedBy: "Bob" },
    ],
  };
  const panel = {
    repo: REPO,
    state,
    toast,
    refreshAfterAction,
    registerLauncher: (part: typeof registered) => {
      registered = part;
      return () => {};
    },
  };
  let go: ReturnType<typeof vi.spyOn>;

  function mount(p: object = panel) {
    vi.mocked(usePanel).mockReturnValue(p as never);
    render(
      <LaunchProvider>
        <div>child</div>
      </LaunchProvider>,
    );
  }

  beforeEach(() => {
    window.localStorage.clear();
    window.localStorage.setItem("bp_who", "Ann");
    toast.mockReset();
    refreshAfterAction.mockReset();
    refresh.mockReset();
    registered = {};
    vi.mocked(reserve).mockReset();
    go = vi.spyOn(transport, "go").mockImplementation(() => {});
    vi.spyOn(transport, "silent").mockImplementation(() => {});
    vi.spyOn(transport, "watch").mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("does not refresh just because the state changed or the provider mounted", () => {
    mount();
    expect(refreshAfterAction).not.toHaveBeenCalled();
  });

  it("reserved: no refresh before Open launcher, one refresh after it", async () => {
    mount();
    vi.mocked(reserve).mockResolvedValue({ status: "reserved", detail: "ok" });
    registered.start!("C-010");
    await screen.findByRole("dialog");
    expect(refreshAfterAction).not.toHaveBeenCalled();
    expect(go).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Open launcher" }));
    await waitFor(() => expect(go).toHaveBeenCalledTimes(1));
    expect(refreshAfterAction).toHaveBeenCalledTimes(1);
  });

  it("taken: refreshes because the panel was wrong", async () => {
    mount();
    vi.mocked(reserve).mockResolvedValue({ status: "taken", detail: "Held by Bob" });
    registered.start!("C-010");
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Open launcher" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Held by Bob", "error"));
    expect(refreshAfterAction).toHaveBeenCalledTimes(1);
  });

  it("not_ready: refreshes because the panel was wrong", async () => {
    mount();
    vi.mocked(reserve).mockResolvedValue({ status: "not_ready", detail: "Not ready" });
    registered.start!("C-010");
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Open launcher" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Not ready", "info"));
    expect(refreshAfterAction).toHaveBeenCalledTimes(1);
  });

  it("startMany: one refresh after the batch", async () => {
    mount();
    vi.mocked(reserve).mockImplementation(async (_repo: string, id: string) =>
      id === "C-012" ? { status: "taken", detail: "Held by Bob" } : { status: "reserved", detail: "ok" },
    );
    registered.startMany!(["C-010", "C-012"]);
    await waitFor(() => expect(go).toHaveBeenCalledTimes(1));
    expect(refreshAfterAction).toHaveBeenCalledTimes(1);
  });

  it("startMany: refreshes also when every reserve is rejected", async () => {
    mount();
    vi.mocked(reserve).mockResolvedValue({ status: "taken", detail: "Held by Bob" });
    registered.startMany!(["C-010", "C-012"]);
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Not started: C-010 (taken), C-012 (taken)", "error"));
    expect(refreshAfterAction).toHaveBeenCalledTimes(1);
    expect(go).not.toHaveBeenCalled();
  });

  it("open refreshes after its sync, but not for a merged cell", () => {
    mount();
    registered.open!("C-001");
    expect(refreshAfterAction).not.toHaveBeenCalled();
    registered.open!("C-011");
    expect(go).toHaveBeenCalledTimes(1);
    expect(refreshAfterAction).toHaveBeenCalledTimes(1);
  });

  it("falls back to refresh when the panel has no refreshAfterAction", async () => {
    mount({ ...panel, refreshAfterAction: undefined, refresh });
    vi.mocked(reserve).mockResolvedValue({ status: "taken", detail: "Held by Bob" });
    registered.start!("C-010");
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Open launcher" }));
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  });

  it("a refresh that throws does not break the start flow", async () => {
    refreshAfterAction.mockImplementation(() => {
      throw new Error("offline");
    });
    mount();
    vi.mocked(reserve).mockResolvedValue({ status: "reserved", detail: "ok" });
    registered.start!("C-010");
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Open launcher" }));
    await waitFor(() => expect(go).toHaveBeenCalledTimes(1));
  });
});

describe("stewardUrl", () => {
  it("adds a valid code, and refuses a bad code; the longest valid link fits in 400 characters", () => {
    expect(stewardUrl(REPO, "Ann", CODE)).toBe(`blueprint://steward?repo=abbashaji%2Fpanel&who=Ann&code=${CODE}`);
    for (const code of ["", "short", "x".repeat(15), "x".repeat(65), `${CODE}&x=1`, `${CODE}\n`, "has space 0123456789"]) {
      expect(() => stewardUrl(REPO, "Ann", code)).toThrow();
    }
    expect(() => stewardUrl(REPO, "Ann", "x".repeat(64))).not.toThrow();
    const repo = `${"a".repeat(100)}/${"b".repeat(100)}`;
    expect(stewardUrl(repo, "x".repeat(40), "c".repeat(64)).length).toBeLessThanOrEqual(400);
  });

  it("builds the steward link from valid input", () => {
    expect(stewardUrl(REPO, "Ann B")).toBe("blueprint://steward?repo=abbashaji%2Fpanel&who=Ann%20B");
  });

  it("refuses bad input", () => {
    for (const repo of ["", "x", "a b/c", "a/b/c", "a/b&x=1", "a/b\n"]) expect(() => stewardUrl(repo, "Ann")).toThrow();
    for (const who of ["", "a&b", "a=b", "x".repeat(41), "x\ny", "<b>"]) expect(() => stewardUrl(REPO, who)).toThrow();
    const repo = `${"a".repeat(100)}/${"b".repeat(100)}`;
    expect(() => stewardUrl(repo, "x".repeat(40))).not.toThrow();
  });
});

describe("startSteward", () => {
  const toast = vi.fn();
  const refreshAfterAction = vi.fn();
  let registered: { startSteward?: () => void } = {};
  const panel = {
    repo: REPO,
    state: { cells: [] },
    toast,
    refreshAfterAction,
    registerLauncher: (part: typeof registered) => {
      registered = part;
      return () => {};
    },
  };
  let go: ReturnType<typeof vi.spyOn>;
  let watch: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    window.localStorage.clear();
    toast.mockReset();
    refreshAfterAction.mockReset();
    window.sessionStorage.clear();
    vi.mocked(stewardCode).mockReset();
    vi.mocked(stewardCode).mockResolvedValue({ ok: true, code: CODE, expires_in: 300 });
    registered = {};
    vi.mocked(usePanel).mockReturnValue(panel as never);
    vi.mocked(reserve).mockReset();
    go = vi.spyOn(transport, "go").mockImplementation(() => {});
    vi.spyOn(transport, "silent").mockImplementation(() => {});
    watch = vi.spyOn(transport, "watch").mockImplementation(() => {});
    render(
      <LaunchProvider>
        <div>child</div>
      </LaunchProvider>,
    );
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("registers startSteward", () => {
    expect(registered.startSteward).toBeTypeOf("function");
  });

  const typeKey = async (value: string, remember = false) => {
    const input = await screen.findByLabelText("Admin key");
    fireEvent.change(input, { target: { value } });
    if (remember) fireEvent.click(screen.getByRole("checkbox", { name: "Remember on this computer" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  };
  const forbidden = () => Object.assign(new Error("Wrong admin key"), { status: 403 });

  it("a stored key means no dialog", async () => {
    window.localStorage.setItem("bp_who", "Ann");
    window.localStorage.setItem("bp_owner_key", KEY);
    registered.startSteward!();
    await waitFor(() => expect(go).toHaveBeenCalledTimes(1));
    expect(screen.queryByLabelText("Admin key")).toBeNull();
    expect(stewardCode).toHaveBeenCalledTimes(1);
    expect(stewardCode).toHaveBeenCalledWith(REPO, KEY);
  });

  it("no key asks once, and the next start needs no dialog", async () => {
    window.localStorage.setItem("bp_who", "Ann");
    registered.startSteward!();
    await screen.findByLabelText("Admin key");
    expect(go).not.toHaveBeenCalled();
    expect(stewardCode).not.toHaveBeenCalled();
    await typeKey(KEY);
    await waitFor(() => expect(go).toHaveBeenCalledTimes(1));
    expect(stewardCode).toHaveBeenCalledWith(REPO, KEY);
    expect(screen.queryByLabelText("Admin key")).toBeNull();
    registered.startSteward!();
    await waitFor(() => expect(go).toHaveBeenCalledTimes(2));
    expect(screen.queryByLabelText("Admin key")).toBeNull();
  });

  it("Remember on this computer writes localStorage and not sessionStorage", async () => {
    window.localStorage.setItem("bp_who", "Ann");
    registered.startSteward!();
    await typeKey(KEY, true);
    await waitFor(() => expect(go).toHaveBeenCalledTimes(1));
    expect(window.localStorage.getItem("bp_owner_key")).toBe(KEY);
    expect(window.sessionStorage.getItem("bp_owner_key")).toBeNull();
  });

  it("not remembering writes sessionStorage only", async () => {
    window.localStorage.setItem("bp_who", "Ann");
    registered.startSteward!();
    await typeKey(KEY);
    await waitFor(() => expect(go).toHaveBeenCalledTimes(1));
    expect(window.sessionStorage.getItem("bp_owner_key")).toBe(KEY);
    expect(window.localStorage.getItem("bp_owner_key")).toBeNull();
  });

  it("a 403 clears the stored key and asks again once", async () => {
    window.localStorage.setItem("bp_who", "Ann");
    window.localStorage.setItem("bp_owner_key", "old-wrong-key");
    vi.mocked(stewardCode).mockRejectedValueOnce(forbidden());
    registered.startSteward!();
    await screen.findByLabelText("Admin key");
    expect(window.localStorage.getItem("bp_owner_key")).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("not accepted");
    expect(go).not.toHaveBeenCalled();
    await typeKey(KEY);
    await waitFor(() => expect(go).toHaveBeenCalledTimes(1));
    expect(vi.mocked(stewardCode).mock.calls.map((c) => c[1])).toEqual(["old-wrong-key", KEY]);
  });

  it("a second 403 stops with a toast and forgets the key", async () => {
    window.localStorage.setItem("bp_who", "Ann");
    window.localStorage.setItem("bp_owner_key", "old-wrong-key");
    vi.mocked(stewardCode).mockRejectedValue(forbidden());
    registered.startSteward!();
    await typeKey("another-wrong-key");
    await waitFor(() => expect(toast).toHaveBeenCalledWith("The admin key was not accepted.", "error"));
    expect(stewardCode).toHaveBeenCalledTimes(2);
    expect(go).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("Admin key")).toBeNull();
    expect(window.sessionStorage.getItem("bp_owner_key")).toBeNull();
    expect(window.localStorage.getItem("bp_owner_key")).toBeNull();
  });

  it("the opened URL has the code and never the key, and no toast shows either", async () => {
    window.localStorage.setItem("bp_who", "Ann");
    registered.startSteward!();
    await typeKey(KEY, true);
    await waitFor(() => expect(go).toHaveBeenCalledTimes(1));
    const url = String(go.mock.calls[0]![0]);
    expect(url).toContain(`&code=${CODE}`);
    expect(url).not.toContain(KEY);
    for (const call of toast.mock.calls) {
      expect(String(call[0])).not.toContain(KEY);
      expect(String(call[0])).not.toContain(CODE);
    }
  });

  it("another error shows a toast without the key and opens nothing", async () => {
    window.localStorage.setItem("bp_who", "Ann");
    window.localStorage.setItem("bp_owner_key", KEY);
    vi.mocked(stewardCode).mockRejectedValue(new Error(`boom ${KEY}`));
    registered.startSteward!();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Could not get a steward code. Try again.", "error"));
    expect(go).not.toHaveBeenCalled();
    expect(window.localStorage.getItem("bp_owner_key")).toBe(KEY);
  });

  it("Cancel opens nothing and keeps nothing", async () => {
    window.localStorage.setItem("bp_who", "Ann");
    registered.startSteward!();
    await screen.findByLabelText("Admin key");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByLabelText("Admin key")).toBeNull());
    expect(stewardCode).not.toHaveBeenCalled();
    expect(go).not.toHaveBeenCalled();
    expect(window.localStorage.getItem("bp_owner_key")).toBeNull();
    expect(window.sessionStorage.getItem("bp_owner_key")).toBeNull();
  });

  it("fires the steward URL once with the code, without reserving, then refreshes", async () => {
    window.localStorage.setItem("bp_who", "Ann");
    window.localStorage.setItem("bp_owner_key", KEY);
    registered.startSteward!();
    await waitFor(() => expect(go).toHaveBeenCalledTimes(1));
    expect(go).toHaveBeenCalledWith(`blueprint://steward?repo=abbashaji%2Fpanel&who=Ann&code=${CODE}`);
    expect(reserve).not.toHaveBeenCalled();
    await waitFor(() => expect(refreshAfterAction).toHaveBeenCalledTimes(1));
  });

  it("shows the launcher hint when the launcher is missing", async () => {
    window.localStorage.setItem("bp_who", "Ann");
    window.localStorage.setItem("bp_owner_key", KEY);
    watch.mockImplementation((onMissing: () => void) => onMissing());
    registered.startSteward!();
    expect(toast).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("Nothing opened? Install the launcher first: run launcher/install.ps1, then try again.", "info"),
    );
  });

  it("asks for a name first when none is saved", async () => {
    window.localStorage.setItem("bp_owner_key", KEY);
    registered.startSteward!();
    const input = await screen.findByLabelText("Display name");
    expect(go).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "a&b" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(go).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "Ann" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(go).toHaveBeenCalledTimes(1));
    expect(go).toHaveBeenCalledWith(`blueprint://steward?repo=abbashaji%2Fpanel&who=Ann&code=${CODE}`);
    expect(window.localStorage.getItem("bp_who")).toBe("Ann");
    expect(reserve).not.toHaveBeenCalled();
  });
});

describe("OwnerKeyDialog", () => {
  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it("Forget the key removes the key from both storages", () => {
    window.localStorage.setItem("bp_owner_key", "k1");
    window.sessionStorage.setItem("bp_owner_key", "k2");
    render(<OwnerKeyDialog open retry={false} onSubmit={() => {}} onCancel={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Forget the key" }));
    expect(window.localStorage.getItem("bp_owner_key")).toBeNull();
    expect(window.sessionStorage.getItem("bp_owner_key")).toBeNull();
  });

  it("says that a remembered key sits in plain browser storage, and hands the key to onSubmit", () => {
    const onSubmit = vi.fn();
    render(<OwnerKeyDialog open retry={false} onSubmit={onSubmit} onCancel={() => {}} />);
    expect(screen.getByText(/plain text in this browser's storage/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Admin key"), { target: { value: ` ${KEY} ` } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(onSubmit).toHaveBeenCalledWith(KEY, false);
  });
});

describe("syncUrl limits", () => {
  const ids = Array.from({ length: 120 }, (_, i) => `C-${String(i + 1).padStart(3, "0")}`);
  const encoded = (u: string) => u.split(",").join("%2C");

  it("keeps at most 30 newest ids and passes the length rule, also with %2C", () => {
    const url = syncUrl(REPO, ids);
    const list = url.split("merged=")[1]!.split(",");
    expect(list.length).toBeLessThanOrEqual(30);
    expect(list[0]).toBe("C-120");
    expect(url.length).toBeLessThanOrEqual(330);
    expect(encoded(url).length).toBeLessThanOrEqual(330);
  });

  it("keeps fewer ids when the repo name is long and still throws when none fits", () => {
    const repo = `${"a".repeat(100)}/${"b".repeat(100)}`;
    const url = syncUrl(repo, ids);
    expect(url.split("merged=")[1]!.split(",").length).toBeGreaterThan(0);
    expect(encoded(url).length).toBeLessThanOrEqual(330);
    expect(() => syncUrl(REPO, [])).toThrow();
  });
});

describe("LaunchProvider sync and start links", () => {
  const toast = vi.fn();
  let registered: {
    start?: (id: string) => void;
    startMany?: (ids: string[]) => void;
    open?: (id: string) => void;
    sync?: (ids: string[]) => void;
  } = {};
  const panel = {
    repo: REPO,
    state: {
      cells: [
        { id: "C-001", status: "done", reservedBy: null },
        { id: "C-010", status: "ready", reservedBy: null },
        { id: "C-011", status: "running", reservedBy: "Bob" },
      ],
    },
    toast,
    registerLauncher: (part: typeof registered) => {
      registered = part;
      return () => {};
    },
  };
  let go: ReturnType<typeof vi.spyOn>;
  let silent: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
    window.localStorage.setItem("bp_who", "Ann");
    toast.mockReset();
    registered = {};
    vi.mocked(usePanel).mockReturnValue(panel as never);
    vi.mocked(reserve).mockReset();
    go = vi.spyOn(transport, "go").mockImplementation(() => {});
    silent = vi.spyOn(transport, "silent").mockImplementation(() => {});
    vi.spyOn(transport, "watch").mockImplementation(() => {});
    render(
      <LaunchProvider>
        <div>child</div>
      </LaunchProvider>,
    );
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("sends the merged set once on mount and remembers its signature per repo", () => {
    expect(silent).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem(`bp_sync_sig_${REPO}`)).toBe("C-001");
  });

  it("startMany fires exactly one go and no silent link, also in the seconds after", async () => {
    silent.mockClear();
    vi.mocked(reserve).mockResolvedValue({ status: "reserved", detail: "ok" });
    await act(async () => {
      registered.startMany!(["C-010"]);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(go).toHaveBeenCalledTimes(1);
    expect(silent).not.toHaveBeenCalled();
    vi.advanceTimersByTime(4000);
    expect(silent).not.toHaveBeenCalled();
  });

  it("start sends no silent link before the confirm click", async () => {
    silent.mockClear();
    vi.mocked(reserve).mockResolvedValue({ status: "reserved", detail: "ok" });
    await act(async () => {
      registered.start!("C-010");
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(reserve).not.toHaveBeenCalled();
    expect(silent).not.toHaveBeenCalled();
    expect(go).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Open launcher" }));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(reserve).toHaveBeenCalledTimes(1);
    expect(go).toHaveBeenCalledTimes(1);
    expect(silent).not.toHaveBeenCalled();
  });

  it("an unchanged merged set sends nothing", () => {
    vi.advanceTimersByTime(10000);
    registered.sync!(["C-001"]);
    registered.sync!(["C-001", "C-001"]);
    vi.advanceTimersByTime(10000);
    expect(silent).toHaveBeenCalledTimes(1);
  });

  it("a changed merged set sends once", () => {
    vi.advanceTimersByTime(3000);
    registered.sync!(["C-001", "C-002"]);
    expect(silent).toHaveBeenCalledTimes(2);
    expect(silent).toHaveBeenLastCalledWith("blueprint://sync?repo=abbashaji%2Fpanel&merged=C-002,C-001");
    registered.sync!(["C-002", "C-001"]);
    vi.advanceTimersByTime(10000);
    expect(silent).toHaveBeenCalledTimes(2);
    expect(window.localStorage.getItem(`bp_sync_sig_${REPO}`)).toBe("C-001,C-002");
  });

  it("a sync right after a go is delayed until 5 seconds have passed", () => {
    vi.advanceTimersByTime(3000);
    registered.open!("C-011");
    expect(go).toHaveBeenCalledTimes(1);
    registered.sync!(["C-001", "C-002"]);
    expect(silent).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(4999);
    expect(silent).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(silent).toHaveBeenCalledTimes(2);
  });
});
