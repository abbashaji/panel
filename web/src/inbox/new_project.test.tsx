// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import NewProject from "./NewProject";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const REPO = "acme/widgets";
const IDEA = "A small web app where a team records the widgets it builds, searches them by name and sees who changed each one last.";

function show(adminKey: string, onBadKey: () => void = () => {}) {
  render(<NewProject adminKey={adminKey} onBadKey={onBadKey} notify={() => {}} />);
  fireEvent.change(screen.getByLabelText("Repository"), { target: { value: REPO } });
  fireEvent.change(screen.getByLabelText("Idea"), { target: { value: IDEA } });
  return screen.getByRole("button", { name: "Create project" }) as HTMLButtonElement;
}

function stubFetch() {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ ok: false, error: "forbidden" }), { status: 403 }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

describe("New project admin key", () => {
  it("disables submit while the key is empty and says the key is needed", () => {
    expect(show("").disabled).toBe(true);
    expect(screen.getByText("Enter the admin key above to create a project.")).toBeTruthy();
  });

  it("sends admin_key, and on 403 reports a wrong key and keeps the input", async () => {
    const fetch = stubFetch();
    const onBadKey = vi.fn();
    fireEvent.click(show("k-123", onBadKey));

    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Wrong admin key."));
    expect(onBadKey).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1].body))).toMatchObject({ repo: REPO, admin_key: "k-123" });
    expect((screen.getByLabelText("Repository") as HTMLInputElement).value).toBe(REPO);
    expect((screen.getByLabelText("Idea") as HTMLTextAreaElement).value).toBe(IDEA);
  });
});
