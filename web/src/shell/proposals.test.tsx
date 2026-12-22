import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProposalView } from "../core/types";

const h = vi.hoisted(() => ({
  toast: vi.fn(),
  refresh: vi.fn(),
  publish: vi.fn(),
  state: undefined as unknown,
}));

vi.mock("../core/store", () => ({
  usePanel: () => ({ repo: "o/r", state: h.state, toast: h.toast, refresh: h.refresh }),
}));
vi.mock("../core/api", async (orig) => ({
  ...(await orig<typeof import("../core/api")>()),
  publishProposal: h.publish,
}));

import { ApiError } from "../core/api";
import ProposalsCard from "./ProposalsCard";

const proposed: ProposalView = {
  wave: "wave-b",
  title: "Wave B",
  final: false,
  status: "proposed",
  treeSha: "sha123",
  cells: [
    { id: "C-200", title: "Build thing", after: ["C-199"], outputs: ["a.ts"], allowedPaths: ["web/src/a.ts"], commands: ["npm test"] },
    { id: "C-201", title: "Plan wave C", after: [], outputs: [], allowedPaths: ["proposals/wave-c/"], commands: ["npm run lint"] },
  ],
};
const published: ProposalView = { ...proposed, wave: "wave-a", title: "Wave A", status: "published", treeSha: "sha999" };

function setProposals(p?: ProposalView[]) {
  h.state = p ? { proposals: p } : {};
}

function openList() {
  render(<ProposalsCard />);
  fireEvent.click(screen.getByRole("button", { name: /^Proposals/ }));
}

async function openDialog() {
  openList();
  fireEvent.click(screen.getByRole("button", { name: "Publish" }));
  return (await screen.findByLabelText(/admin key/i)) as HTMLInputElement;
}

beforeEach(() => {
  h.toast.mockReset();
  h.refresh.mockReset().mockResolvedValue(undefined);
  h.publish.mockReset();
  setProposals([proposed]);
});
afterEach(cleanup);

describe("ProposalsCard", () => {
  it("is hidden with no proposals", () => {
    setProposals(undefined);
    const { container } = render(<ProposalsCard />);
    expect(container.innerHTML).toBe("");
    cleanup();
    setProposals([]);
    expect(render(<ProposalsCard />).container.innerHTML).toBe("");
  });

  it("shows a proposed card with its cells and a Publish button", () => {
    openList();
    expect(screen.getByText("Wave B")).toBeTruthy();
    expect(screen.getByText("Proposed")).toBeTruthy();
    expect(screen.getByText("C-200")).toBeTruthy();
    expect(screen.getByText(/Build thing/)).toBeTruthy();
    expect(screen.getByText(/depends on: C-199/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Publish" })).toBeTruthy();
  });

  it("shows published proposals quietly, without cells or a button", () => {
    setProposals([published]);
    openList();
    expect(screen.getByText("Wave A")).toBeTruthy();
    expect(screen.getByText("Published")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Publish" })).toBeNull();
    expect(screen.queryByText("C-200")).toBeNull();
  });
});

describe("PublishProposalDialog", () => {
  it("shows paths, commands and the CI sentence before the key is asked", async () => {
    const input = await openDialog();
    const sentence = screen.getByText(/Publishing lets these commands run in CI/);
    expect(screen.getByText("web/src/a.ts")).toBeTruthy();
    expect(screen.getByText("proposals/wave-c/")).toBeTruthy();
    const cmd = screen.getByText("npm test");
    expect(screen.getByText("npm run lint")).toBeTruthy();
    expect(sentence.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(cmd.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("publishes with the shown tree sha and reports the text result", async () => {
    h.publish.mockResolvedValue("OK published wave-b");
    const input = await openDialog();
    fireEvent.change(input, { target: { value: "secret" } });
    fireEvent.submit(input.closest("form") as HTMLFormElement);
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith("OK published wave-b", "success"));
    expect(h.publish).toHaveBeenCalledWith("o/r", "wave-b", "sha123", "secret");
    await waitFor(() => expect(screen.queryByLabelText(/admin key/i)).toBeNull());
  });

  it("reports a wrong key and keeps the dialog open with an empty field", async () => {
    h.publish.mockRejectedValue(new ApiError(403, "forbidden"));
    const input = await openDialog();
    fireEvent.change(input, { target: { value: "bad" } });
    fireEvent.submit(input.closest("form") as HTMLFormElement);
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith("Wrong admin key.", "error"));
    expect((screen.getByLabelText(/admin key/i) as HTMLInputElement).value).toBe("");
  });

  it("tells the owner to reload and review again on a stale proposal", async () => {
    h.publish.mockRejectedValue(new ApiError(409, "stale proposal"));
    const input = await openDialog();
    fireEvent.change(input, { target: { value: "secret" } });
    fireEvent.submit(input.closest("form") as HTMLFormElement);
    await waitFor(() => expect(h.toast).toHaveBeenCalled());
    const [msg, kind] = h.toast.mock.calls[0] as [string, string];
    expect(kind).toBe("error");
    expect(msg).toMatch(/reload/i);
    expect(msg).toMatch(/review/i);
  });

  it("clears the key when the dialog is closed", async () => {
    const input = await openDialog();
    fireEvent.change(input, { target: { value: "secret" } });
    expect(input.value).toBe("secret");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByLabelText(/admin key/i)).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Publish" }));
    const again = (await screen.findByLabelText(/admin key/i)) as HTMLInputElement;
    expect(again.value).toBe("");
    expect(h.publish).not.toHaveBeenCalled();
  });
});
