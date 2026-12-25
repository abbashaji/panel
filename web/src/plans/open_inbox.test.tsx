import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import InboxLauncher from "../inbox/InboxLauncher";
import PlanRow from "./PlanRow";

const plans = vi.hoisted(() => [
  { id: "W-001", intent: "First intent", state: "waiting", cells: [], merged: 0 },
  { id: "W-002", intent: "Second intent", state: "building", cells: [], merged: 0 },
]);

vi.mock("../core/store", () => ({
  usePanel: () => ({ repo: "o/r", state: { plans }, toast: () => {}, refresh: async () => {}, launcher: { start: () => {} } }),
}));
vi.mock("../inbox/InboxSection", () => ({ default: () => <p>Inbox body</p> }));

afterEach(cleanup);

function setup() {
  render(
    <>
      <InboxLauncher />
      <PlanRow />
    </>,
  );
}

describe("Open in Inbox", () => {
  it("opens the Inbox tab from a waiting plan and returns focus to its box", async () => {
    setup();
    const box = screen.getByRole("button", { name: /W-001/ });

    // Leave the owner dialog on another tab first.
    fireEvent.click(screen.getByRole("button", { name: "Inbox" }));
    fireEvent.click(screen.getByRole("tab", { name: "Status" }));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    fireEvent.click(box);
    fireEvent.click(screen.getByRole("button", { name: "Open in Inbox" }));
    expect(await screen.findByRole("dialog", { name: "Owner" })).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Plan W-001" })).toBeNull();
    expect(screen.getByRole("tab", { name: "Inbox" }).getAttribute("aria-selected")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(document.activeElement).toBe(box));
  });

  it("has no such button for other states", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: /W-002/ }));
    expect(screen.getByRole("dialog", { name: "Plan W-002" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open in Inbox" })).toBeNull();
  });
});
