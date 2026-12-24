import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProposalView } from "../core/types";

const h = vi.hoisted(() => ({
  toast: vi.fn(),
  refresh: vi.fn(),
  reject: vi.fn(),
  state: undefined as unknown,
}));

vi.mock("../core/store", () => ({
  usePanel: () => ({ repo: "o/r", state: h.state, toast: h.toast, refresh: h.refresh }),
}));
vi.mock("../core/api", async (orig) => ({
  ...(await orig<typeof import("../core/api")>()),
  rejectProposal: h.reject,
}));

import { ApiError } from "../core/api";
import ProposalsCard from "./ProposalsCard";

const proposed: ProposalView = {
  wave: "wave-b",
  title: "Wave B",
  final: false,
  status: "proposed",
  treeSha: "sha123",
  cells: [],
};

async function openConfirm() {
  render(<ProposalsCard />);
  fireEvent.click(screen.getByRole("button", { name: /^Proposals/ }));
  fireEvent.click(screen.getByRole("button", { name: "Reject" }));
  return (await screen.findByLabelText(/admin key/i)) as HTMLInputElement;
}

function send(input: HTMLInputElement, key: string) {
  fireEvent.change(input, { target: { value: key } });
  fireEvent.submit(input.closest("form") as HTMLFormElement);
}

beforeEach(() => {
  h.toast.mockReset();
  h.refresh.mockReset().mockResolvedValue(undefined);
  h.reject.mockReset().mockResolvedValue(undefined);
  h.state = { proposals: [proposed] };
});
afterEach(cleanup);

describe("Reject a proposal", () => {
  it("has no Reject button on a published proposal", () => {
    h.state = { proposals: [{ ...proposed, status: "published" }] };
    render(<ProposalsCard />);
    fireEvent.click(screen.getByRole("button", { name: /^Proposals/ }));
    expect(screen.queryByRole("button", { name: "Reject" })).toBeNull();
  });

  it("confirms with the typed key, then refreshes", async () => {
    send(await openConfirm(), "secret");
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith("Rejected wave-b.", "success"));
    expect(h.reject).toHaveBeenCalledWith("o/r", "wave-b", "sha123", "secret");
    expect(h.refresh).toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByLabelText(/admin key/i)).toBeNull());
  });

  it("does nothing on cancel", async () => {
    const input = await openConfirm();
    fireEvent.change(input, { target: { value: "secret" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByLabelText(/admin key/i)).toBeNull());
    expect(h.reject).not.toHaveBeenCalled();
  });

  it("shows the server's error and keeps the dialog open with an empty field", async () => {
    h.reject.mockRejectedValue(new ApiError(403, "forbidden"));
    send(await openConfirm(), "bad");
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith("forbidden", "error"));
    expect((screen.getByLabelText(/admin key/i) as HTMLInputElement).value).toBe("");
  });
});
