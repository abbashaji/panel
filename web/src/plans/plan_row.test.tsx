import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import PlanRow from "./PlanRow";

const clear = vi.fn(async (..._a: string[]) => ({ text: "ok" }));
vi.mock("../core/api", () => ({ clearFeedback: (...a: string[]) => clear(...a) }));

const plans = [
  { id: "W-002", intent: "I-002", state: "needs_you", cells: [], merged: 0, question: "Which\u202e one?" },
  { id: "W-001", intent: "I-001", state: "building", cells: ["C-001", "C-002"], merged: 1 },
];
const panel = { repo: "demo/panel", state: { plans }, toast: vi.fn(), refresh: vi.fn(async () => {}) };
vi.mock("../core/store", () => ({ usePanel: () => panel }));

describe("PlanRow", () => {
  afterEach(cleanup);

  it("orders boxes by id and shows progress only with cells", () => {
    render(<PlanRow />);
    const [first, second] = screen.getAllByRole("button");
    expect(first.textContent).toContain("W-001");
    expect(first.textContent).toContain("1/2 cells");
    expect(second.textContent).toContain("Needs you");
    expect(second.textContent).not.toContain("cells");
  });

  it("shows hidden characters and clears feedback with a typed key", () => {
    render(<PlanRow />);
    fireEvent.click(screen.getByRole("button", { name: /W-002/ }));
    expect(screen.getByRole("dialog").textContent).toContain("Which\\u202e one?");
    const action = screen.getByRole("button", { name: "Clear feedback" }) as HTMLButtonElement;
    expect(action.disabled).toBe(true);
    const key = screen.getByLabelText(/Admin key for W-002/) as HTMLInputElement;
    fireEvent.change(key, { target: { value: "k" } });
    fireEvent.click(action);
    expect(clear).toHaveBeenCalledWith("demo/panel", "W-002", "k");
    expect(key.value).toBe("");
  });
});
