import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import ProjectsPage from "./ProjectsPage";

const KEY = "secret-admin-key";

const listing = {
  kit_version: "2.0.0",
  projects: [
    { repo: "o/old", installed: "1.0.0", current: false, self: false },
    { repo: "o/new", installed: "2.0.0", current: true, self: false },
    { repo: "o/panel", installed: "1.5.0", current: false, self: true },
  ],
  truncated: false,
};

function stubFetch(status = 200, post: unknown = { ok: true, result: "upgraded to 2.0.0" }, list: unknown = listing) {
  const mock = vi.fn(async (_url: string, init?: RequestInit) =>
    init?.method === "POST" ? new Response(JSON.stringify(post), { status }) : new Response(JSON.stringify(list), { status: 200 }),
  );
  vi.stubGlobal("fetch", mock);
  return mock;
}

const posts = (mock: ReturnType<typeof stubFetch>) => mock.mock.calls.filter((c) => c[1]?.method === "POST");
const row = async (repo: string) => within(await screen.findByRole("listitem", { name: repo }));

function show(onBadKey = vi.fn()) {
  render(<ProjectsPage adminKey={KEY} onBadKey={onBadKey} notify={() => {}} />);
  return onBadKey;
}

async function confirmUpgrade() {
  fireEvent.click((await row("o/old")).getByRole("button", { name: "Upgrade" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm upgrade" }));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("projects", () => {
  it("lists repos with version and state; only outdated non-self can be upgraded", async () => {
    const fetchMock = stubFetch();
    show();
    const old = await row("o/old");
    expect(old.getByText("1.0.0")).toBeTruthy();
    expect(old.getByText("outdated")).toBeTruthy();
    expect((await row("o/new")).getByText("current")).toBeTruthy();
    expect((await row("o/panel")).getByText("upgraded by hand")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Upgrade" })).toHaveLength(1);
    expect(screen.queryByText(/More projects exist/)).toBeNull();
    expect(fetchMock.mock.calls[0][0]).toBe("/panel/api/projects");
  });

  it("says when the list is truncated", async () => {
    stubFetch(200, {}, { ...listing, truncated: true });
    show();
    expect(await screen.findByText(/More projects exist/)).toBeTruthy();
  });

  it("posts one repo after confirmation, shows the result and reloads", async () => {
    const confirm = vi.fn();
    vi.stubGlobal("confirm", confirm);
    const fetchMock = stubFetch();
    show();
    await confirmUpgrade();
    expect((await screen.findByRole("status")).textContent).toContain("upgraded to 2.0.0");
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(posts(fetchMock)).toHaveLength(1);
    expect(posts(fetchMock)[0][0]).toBe("/panel/api/init-blueprint");
    expect(JSON.parse(String(posts(fetchMock)[0][1]?.body))).toEqual({ repo: "o/old", upgrade: true, admin_key: KEY });
    expect(confirm).not.toHaveBeenCalled();
  });

  it("does nothing on cancel", async () => {
    const fetchMock = stubFetch();
    show();
    fireEvent.click((await row("o/old")).getByRole("button", { name: "Upgrade" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("button", { name: "Confirm upgrade" })).toBeNull();
    expect(posts(fetchMock)).toHaveLength(0);
  });

  it("reports a refused upgrade and drops the wrong key", async () => {
    const fetchMock = stubFetch(403, { ok: false });
    const onBadKey = show();
    await confirmUpgrade();
    expect((await screen.findByRole("alert")).textContent).toContain("Wrong admin key.");
    expect(onBadKey).toHaveBeenCalled();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
  });

  it("shows the result of a failed upgrade and keeps the key", async () => {
    const fetchMock = stubFetch(200, { ok: false, result: "branch is protected" });
    const onBadKey = show();
    await confirmUpgrade();
    expect((await screen.findByRole("alert")).textContent).toContain("branch is protected");
    expect(onBadKey).not.toHaveBeenCalled();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
  });
});
