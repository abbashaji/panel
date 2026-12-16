import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PanelInbox, PanelStatusView } from "../core/types";
import InboxSection from "./InboxSection";
import StatusSection from "./StatusSection";
import TeamPage from "./TeamPage";

const KEY = "secret-admin-key";

const inbox: PanelInbox = {
  artifacts: {
    intent: [{ path: "intents/I-001.md", blob: "b1", id: "I-001", title: "Faster builds" }],
    decision: [{ path: "decisions/D-002.md", blob: "b2", id: "D-002" }],
  },
  decisions_in_force: [{ id: "D-001", rule: "Keys are never stored" }],
  pending_gate: { tag_sha: "t", main_sha: "m1", changed_files: ["engine/gate.ts"], ahead: 1 },
};

const status: PanelStatusView = {
  cells: { total: 3, by_state: { done: 2, ready: 1 } },
  proposals: { total: 1, proposed: 1, published: 0, partial: 0, waves: [{ wave: "wave-x", status: "proposed" }] },
  artifacts: { total: 2, proposed: 2, accepted: 0, by_kind: { intent: { proposed: 2, accepted: 0 } } },
  decisions_in_force: [{ id: "D-001", rule: "Keys are never stored" }],
  decisions_unread: [],
  pending_gate: 1,
};

function stubFetch(status: number, data: unknown) {
  const mock = vi.fn(async (..._args: [string, RequestInit?]) => new Response(JSON.stringify(data), { status }));
  vi.stubGlobal("fetch", mock);
  return mock;
}

const sent = (mock: ReturnType<typeof stubFetch>, n = 0) => JSON.parse(String(mock.mock.calls[n][1]?.body)) as Record<string, unknown>;

const props = { repo: "o/r", adminKey: KEY, onBadKey: () => {}, notify: () => {}, onDone: () => {} };

const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;

function expectNoStoredKey(spy: { mock: { calls: unknown[][] } }) {
  expect(JSON.stringify(spy.mock.calls)).not.toContain(KEY);
  expect(String(JSON.stringify(window.localStorage))).not.toContain(KEY);
  expect(String(JSON.stringify(window.sessionStorage))).not.toContain(KEY);
  expect(window.location.href).not.toContain(KEY);
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("inbox", () => {
  it("renders intents, decisions and gate changes", () => {
    render(<InboxSection inbox={inbox} {...props} />);
    expect(screen.getByText(/Faster builds/)).toBeTruthy();
    expect(screen.getByRole("listitem", { name: "D-002" })).toBeTruthy();
    expect(screen.getByText("engine/gate.ts")).toBeTruthy();
    expect(screen.getByText(/Keys are never stored/)).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Approve" })).toHaveLength(2);
  });

  it("approves with the blob from state and stores no key", async () => {
    const storage = vi.spyOn(Storage.prototype, "setItem");
    const fetchMock = stubFetch(200, { ok: true });
    const onDone = vi.fn();
    render(<InboxSection inbox={inbox} {...props} onDone={onDone} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Approve" })[0]);
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0][0]).toBe("/panel/api/approvals");
    expect(sent(fetchMock)).toEqual({ repo: "o/r", target: "intents/I-001.md", blob: "b1", verdict: "approve", admin_key: KEY });
    expectNoStoredKey(storage);
  });

  it("asks for the key to promote and shows owner commands", async () => {
    const storage = vi.spyOn(Storage.prototype, "setItem");
    const fetchMock = stubFetch(409, { ok: false, code: "refused", message: "no", instructions: "git tag -f gate m1" });
    render(<InboxSection inbox={inbox} {...props} />);
    expect(button("Promote").disabled).toBe(true);
    const field = screen.getByLabelText(/Admin key to promote/) as HTMLInputElement;
    fireEvent.change(field, { target: { value: KEY } });
    fireEvent.click(button("Promote"));
    expect(await screen.findByText("git tag -f gate m1")).toBeTruthy();
    expect(sent(fetchMock)).toEqual({ repo: "o/r", main_sha: "m1", admin_key: KEY });
    expect(field.value).toBe("");
    expectNoStoredKey(storage);
  });
});

describe("status", () => {
  it("renders the computed status", () => {
    render(<StatusSection status={status} />);
    expect(screen.getByText("Cells (3)")).toBeTruthy();
    expect(screen.getByText("wave-x")).toBeTruthy();
    expect(screen.getByText("2 proposed, 0 accepted")).toBeTruthy();
    expect(screen.getByText("1 changed gate files")).toBeTruthy();
  });
});

describe("team", () => {
  it("creates an invite, shows the token once and stores no key", async () => {
    const storage = vi.spyOn(Storage.prototype, "setItem");
    const fetchMock = stubFetch(200, { ok: true, token: "tok-123" });
    render(<TeamPage {...props} />);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "sam" } });
    const field = screen.getByLabelText(/Admin key to create/) as HTMLInputElement;
    fireEvent.change(field, { target: { value: KEY } });
    fireEvent.click(button("Create invite"));
    expect(await screen.findByText("tok-123")).toBeTruthy();
    expect(sent(fetchMock)).toEqual({ action: "create", name: "sam", repos: ["o/r"], admin_key: KEY });
    expect(field.value).toBe("");
    fireEvent.click(button("Done"));
    expect(screen.queryByText("tok-123")).toBeNull();
    expectNoStoredKey(storage);
  });

  it("lists invites and revokes one with a freshly typed key", async () => {
    const fetchMock = stubFetch(200, { ok: true, invites: [{ id: "a1", name: "sam", repos: ["o/r"], state: "open", expiresAt: 0 }] });
    render(<TeamPage {...props} />);
    fireEvent.click(button("Show invites"));
    expect(await screen.findByRole("listitem", { name: "sam" })).toBeTruthy();
    fireEvent.click(button("Revoke"));
    expect(button("Confirm revoke").disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Admin key to revoke/), { target: { value: KEY } });
    fireEvent.click(button("Confirm revoke"));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Revoke" })).toBeNull());
    expect(sent(fetchMock, 1)).toEqual({ action: "revoke", id: "a1", admin_key: KEY });
  });
});
