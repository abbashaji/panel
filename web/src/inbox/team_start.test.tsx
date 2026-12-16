// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CONSTANT_PROMPT } from "../../../src/prompt";
import TeamPage from "./TeamPage";

afterEach(cleanup);

describe("Team page start section", () => {
  function show(repo: string) {
    render(<TeamPage repo={repo} adminKey="" onBadKey={() => {}} notify={() => {}} />);
  }

  it("shows the constant prompt from src/prompt.ts", () => {
    show("acme/widgets");
    expect(screen.getByTestId("constant-prompt").textContent).toBe(CONSTANT_PROMPT);
  });

  it("shows the start link for the current repo", () => {
    show("acme/widgets");
    expect(screen.getByTestId("start-link").textContent).toBe(`${window.location.origin}/go/acme/widgets`);
  });

  it("follows the repo prop", () => {
    show("other/thing");
    expect(screen.getByTestId("start-link").textContent).toBe(`${window.location.origin}/go/other/thing`);
  });
});
