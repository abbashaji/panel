import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import VersionChip, { type ReleaseStatus } from "./VersionChip";

vi.mock("../core/store", () => ({ usePanel: () => ({ repo: "octo/repo", state: null }) }));

const full: ReleaseStatus = {
  build: { version: "v1.3.0", commit: "0123456789abcdef", built_at: "2026-12-20T10:30:00Z", repo: "octo/repo" },
  main: { ahead: 0, commits_behind_deploy: 0 },
  gate: { ahead: 0, files_changed: false },
};

function stubFetch(body: unknown, ok = true) {
  const fetchMock = vi.fn(() => Promise.resolve({ ok, status: ok ? 200 : 500, json: () => Promise.resolve(body) }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

async function openDialog(name: string) {
  render(<VersionChip />);
  fireEvent.click(await screen.findByRole("button", { name: `Deployed version: ${name}` }));
  screen.getByRole("dialog");
}

const row = (label: string) => screen.getByText(label, { selector: "dt" }).nextElementSibling?.textContent;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("VersionChip", () => {
  it("shows the full data", async () => {
    const fetchMock = stubFetch(full);
    await openDialog("v1.3.0");
    expect(fetchMock).toHaveBeenCalledWith("/panel/api/release-status?repo=octo%2Frepo", { credentials: "same-origin" });
    expect(row("Version")).toBe("v1.3.0");
    expect(row("Commit")).toBe("0123456");
    expect(row("Deployed at")).toBe(new Date("2026-12-20T10:30:00Z").toLocaleString());
    expect(row("Main")).toBe("up to date");
    expect(row("Gate")).toBe("gate up to date");
  });

  it("counts the commits main is ahead", async () => {
    stubFetch({ ...full, main: { ahead: 3, commits_behind_deploy: 0 } });
    await openDialog("v1.3.0");
    expect(row("Main")).toBe("3 commits not deployed");
  });

  it("reports changed gate files", async () => {
    stubFetch({ ...full, gate: { ahead: 2, files_changed: true } });
    await openDialog("v1.3.0");
    expect(row("Gate")).toBe("gate files changed, not promoted");
  });

  it("shows unknown for null values", async () => {
    stubFetch({ build: { version: null, commit: null, built_at: null, repo: null }, main: null, gate: null });
    await openDialog("unknown build");
    for (const label of ["Version", "Commit", "Deployed at", "Main", "Gate"]) expect(row(label)).toBe("unknown");
  });

  it("renders nothing when the request fails", async () => {
    const fetchMock = stubFetch(null, false);
    const { container } = render(<VersionChip />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
    expect(container.innerHTML).toBe("");
  });
});
