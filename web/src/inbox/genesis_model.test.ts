import { describe, expect, it } from "vitest";
import { genesisNote, genesisText, startPath } from "./genesis_model";

describe("genesis due card", () => {
  it("names the intent", () => {
    expect(genesisText({ intentId: "I-001" })).toContain("I-001");
  });

  it("has no note without a rejectNote", () => {
    expect(genesisNote({ intentId: "I-001" })).toBeNull();
    expect(genesisNote({ intentId: "I-001", rejectNote: "" })).toBeNull();
  });

  it("shows hidden characters of the rejectNote", () => {
    expect(genesisNote({ intentId: "I-002", rejectNote: "too\u202ebroad" })).toBe("too\\u202ebroad");
  });

  it("links to the start link of the repo", () => {
    expect(startPath("owner/name")).toBe("/go/owner/name");
  });
});
