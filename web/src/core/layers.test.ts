import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const FILES = [
  "shell/Settings.tsx",
  "shell/Palette.tsx",
  "shell/RepoSwitcher.tsx",
  "core/ToastHost.tsx",
  "launch/RunReadyDialog.tsx",
  "launch/OwnerKeyDialog.tsx",
  "inspector/ReleaseDialog.tsx",
];

// vitest runs with web/ as the working directory
const source = (file: string) => readFileSync(resolve(process.cwd(), "src", file), "utf8");

describe("layer scale", () => {
  it.each(FILES)("%s has no hard-coded layer", (file) => {
    const text = source(file);
    expect(text).not.toMatch(/(?<![\w-])-?z-\d/);
    expect(text).not.toMatch(/(?<![\w-])-?z-\[/);
    expect(text).not.toMatch(/zIndex\s*:\s*["'`]?-?\d/);
  });

  it("ReleaseDialog has no hex colour", () => {
    expect(source("inspector/ReleaseDialog.tsx")).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
});
