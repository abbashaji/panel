// Below lg the inspector is a slide-over that follows the selection (jsdom has no layout, so classes are checked).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import App from "./App";
import { setMockMode } from "./core/api";
import { resetMock } from "./core/mock";
import { panelId } from "./shell/PanelToggle";

vi.mock("./graph/index.tsx", async () => {
  const { usePanel } = await import("./core/store");
  return {
    default: function GraphStub() {
      const { select } = usePanel();
      return (
        <button type="button" onClick={() => select("C-004")}>
          pick a cell
        </button>
      );
    },
  };
});
vi.mock("./inspector/index.tsx", () => ({ default: () => <div>details stub</div> }));

function renderApp() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <App />
    </QueryClientProvider>,
  );
}

const inspector = () => screen.getByRole("complementary", { name: "Inspector" });
const classes = () => inspector().className.split(" ");
const closeButton = () => screen.queryByRole("button", { name: "Close details" });

describe("inspector below lg", () => {
  beforeEach(() => {
    setMockMode(true);
    resetMock();
    window.localStorage.clear();
    window.localStorage.setItem("bp_repo", "demo/panel");
  });
  afterEach(() => {
    cleanup();
    setMockMode(false);
  });

  it("slides over while a cell is selected and Close clears the selection", async () => {
    renderApp();
    const pick = await screen.findByRole("button", { name: "pick a cell" });
    expect(classes()).toContain("hidden");
    expect(closeButton()).toBeNull();

    fireEvent.click(pick);
    expect(classes()).not.toContain("hidden");
    expect(classes()).toEqual(expect.arrayContaining(["fixed", "right-0", "lg:static"]));
    expect(closeButton()?.parentElement?.className).toContain("lg:hidden");

    fireEvent.click(closeButton()!);
    expect(classes()).toContain("hidden");
    expect(classes()).not.toContain("fixed");
    expect(closeButton()).toBeNull();
  });

  it("stays hidden when the user has hidden the panel", async () => {
    renderApp();
    const pick = await screen.findByRole("button", { name: "pick a cell" });
    fireEvent.click(document.getElementById(panelId("inspector"))!.querySelector("button")!);
    fireEvent.click(pick);
    expect(screen.queryByRole("complementary", { name: "Inspector" })).toBeNull();
  });
});
