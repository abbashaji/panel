import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, getState, parseProposals, publishProposal, setMockMode } from "./api";
import { buildMockState } from "./mock";

const wireProposal = {
  wave: "wave-b",
  title: "Wave B",
  final: false,
  status: "proposed",
  tree_sha: "abc123",
  cells: [
    { id: "C-020", title: "One", after: ["C-004"], outputs: ["a.ts"], allowed_paths: ["web/a.ts"], commands: ["npm test"] },
  ],
};

describe("parseProposals", () => {
  it("absent or not an array means empty", () => {
    expect(parseProposals(undefined)).toEqual([]);
    expect(parseProposals(null)).toEqual([]);
    expect(parseProposals("x")).toEqual([]);
    expect(parseProposals({})).toEqual([]);
  });

  it("reads a valid proposal and maps snake_case to camelCase", () => {
    expect(parseProposals([wireProposal])).toEqual([
      {
        wave: "wave-b",
        title: "Wave B",
        final: false,
        status: "proposed",
        treeSha: "abc123",
        cells: [{ id: "C-020", title: "One", after: ["C-004"], outputs: ["a.ts"], allowedPaths: ["web/a.ts"], commands: ["npm test"] }],
      },
    ]);
  });

  it("never crashes on malformed values", () => {
    const bad = [
      null,
      7,
      "x",
      { ...wireProposal, status: "weird" },
      { ...wireProposal, wave: 5 },
      { ...wireProposal, tree_sha: undefined },
      { wave: "wave-c", status: "partial", tree_sha: "t", final: "yes", title: 3, cells: [null, { title: "no id" }, { id: "C-1", after: [1, "C-0"], outputs: "x", commands: null }] },
    ];
    const out = parseProposals(bad);
    expect(out).toEqual([
      {
        wave: "wave-c",
        title: "wave-c",
        final: false,
        status: "partial",
        treeSha: "t",
        cells: [{ id: "C-1", title: "", after: ["C-0"], outputs: [], allowedPaths: [], commands: [] }],
      },
    ]);
  });

  it("a proposal without cells has an empty cell list", () => {
    const out = parseProposals([{ ...wireProposal, cells: "nope" }]);
    expect(out[0]?.cells).toEqual([]);
  });
});

describe("proposals in the client", () => {
  beforeEach(() => setMockMode(false));
  afterEach(() => {
    vi.unstubAllGlobals();
    setMockMode(false);
  });

  const stateWith = (extra: Record<string, unknown>) => ({ repo: "a/b", project: "p", cells: [], ...extra });

  it("getState has no proposals when the Worker sends none", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(stateWith({})), { status: 200 })));
    const s = await getState("a/b");
    expect(s.proposals).toBeUndefined();
  });

  it("getState parses the proposals array", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(stateWith({ proposals: [wireProposal] })), { status: 200 })));
    const s = await getState("a/b");
    expect(s.proposals).toHaveLength(1);
    expect(s.proposals?.[0]?.treeSha).toBe("abc123");
    expect(s.proposals?.[0]?.cells[0]?.allowedPaths).toEqual(["web/a.ts"]);
  });

  it("getState survives a malformed proposals field", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(stateWith({ proposals: 42 })), { status: 200 })));
    const s = await getState("a/b");
    expect(s.proposals).toBeUndefined();
  });

  it("publishProposal posts repo, wave, tree_sha and admin_key and returns the text", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ result: "Published wave-b: 2 cells." }), { status: 200 }));
    vi.stubGlobal("fetch", f);
    const text = await publishProposal("a/b", "wave-b", "abc123", "secret");
    expect(text).toBe("Published wave-b: 2 cells.");
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/panel/api/proposals/publish");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ repo: "a/b", wave: "wave-b", tree_sha: "abc123", admin_key: "secret" });
  });

  it("publishProposal passes plain text through (max 200 chars)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("y".repeat(500), { status: 200 })));
    expect(await publishProposal("a/b", "w", "t", "k")).toHaveLength(200);
  });

  it("a 403 gives ApiError with status 403", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("forbidden", { status: 403 })));
    const err = await publishProposal("a/b", "wave-b", "abc123", "wrong").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(403);
  });

  it("the mock state has one proposed proposal and mock publish needs no network", async () => {
    const p = buildMockState().proposals;
    expect(p).toHaveLength(1);
    expect(p?.[0]?.status).toBe("proposed");
    setMockMode(true);
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    expect(await publishProposal("a/b", "wave-b", "t", "k")).toContain("wave-b");
    expect(f).not.toHaveBeenCalled();
  });
});
