import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProposalView } from "../core/types";

const h = vi.hoisted(() => ({ state: undefined as unknown }));

vi.mock("../core/store", () => ({
  usePanel: () => ({ repo: "o/r", state: h.state, toast: vi.fn(), refresh: vi.fn() }),
}));

import ProposalsCard from "./ProposalsCard";

const proposal: ProposalView = {
  wave: "wave-b",
  title: "Wave\u202e B",
  final: false,
  status: "proposed",
  treeSha: "sha123",
  cells: [
    {
      id: "C-200\u200b",
      title: "Build\u200b thing",
      after: ["C-199\u202e"],
      outputs: [],
      allowedPaths: ["web/src/\u202ea.ts"],
      commands: ["npm test \u202e\u200b"],
    },
  ],
};

afterEach(cleanup);

describe("hidden characters in a proposal", () => {
  it("are shown as escapes in the list and in the Publish dialog", async () => {
    h.state = { proposals: [proposal] };
    render(<ProposalsCard />);
    fireEvent.click(screen.getByRole("button", { name: /^Proposals/ }));
    expect(screen.getByText("Wave\\u202e B")).toBeTruthy();
    expect(screen.getByText("C-200\\u200b")).toBeTruthy();
    expect(screen.getByText(/depends on: C-199\\u202e/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Publish" }));
    await screen.findByLabelText(/admin key/i);
    expect(screen.getByText("npm test \\u202e\\u200b")).toBeTruthy();
    expect(screen.getByText("web/src/\\u202ea.ts")).toBeTruthy();
    expect(screen.getByText("Publish Wave\\u202e B?")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/[\u200b\u202e]/);
  });
});
