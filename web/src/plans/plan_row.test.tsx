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

  it("gives each state its tone, icon and label color", () => {
    const rows = [
      ["due", "Ready to plan", "ready"],
      ["writing", "Being written", "running"],
      ["needs_you", "Needs you", "needs_human"],
      ["waiting", "Waiting for approval", "needs_human"],
      ["sent_back", "Sent back", "waiting"],
      ["building", "Building", "running"],
      ["done", "Done", "done"],
    ];
    const before = panel.state.plans;
    panel.state.plans = rows.map(([state], i) => ({ id: `W-${i}`, intent: "I-001", state, cells: [], merged: 0 }));
    try {
      render(<PlanRow />);
      const icons = new Map<string, string>();
      rows.forEach(([state, label, tone], i) => {
        const box = screen.getByRole("button", { name: new RegExp(`^W-${i}`) });
        const line = screen.getByText(label);
        expect(line.style.color).toBe(`var(--status-text-${tone}, var(--st-${tone}))`);
        icons.set(state, line.querySelector("svg[aria-hidden]")!.innerHTML);
        const css = box.getAttribute("style")!;
        if (state === "done" || state === "sent_back") {
          expect(box.style.background).toBe("var(--surface)");
          expect(box.style.borderColor).toBe("var(--border)");
          expect(box.style.borderStyle).toBe(state === "sent_back" ? "dashed" : "solid");
          expect(css).not.toContain("--st-");
        } else {
          expect(css).toContain(`color-mix(in srgb, var(--st-${tone}) 10%, var(--card))`);
          const full = state === "needs_you" || state === "waiting";
          expect(box.style.borderColor).toBe(full ? `var(--st-${tone})` : `color-mix(in srgb, var(--st-${tone}) 53%, transparent)`);
        }
      });
      expect(icons.get("writing")).toBe(icons.get("building"));
      expect(new Set(icons.values()).size).toBe(6);
      expect(screen.getByRole("button", { name: "Start W-0" })).toBeTruthy();
    } finally {
      panel.state.plans = before;
    }
  });

  it("puts the cell count on its own muted line, only with cells", () => {
    render(<PlanRow />);
    const count = screen.getByText("1/2 cells");
    expect(count.textContent).toBe("1/2 cells");
    expect(count.style.color).toBe("var(--muted)");
    expect(screen.queryByText("0/0 cells")).toBeNull();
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
