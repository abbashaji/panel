import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(resolve(process.cwd(), "src", p), "utf8");
const FILES = ["Sidebar", "ActivityPanel", "Settings", "RepoSwitcher"].map((n) => `shell/${n}.tsx`);

const css = read("theme.css");
const block = (selector: string) => {
  const start = css.indexOf(`\n${selector} {`);
  const body = css.slice(start, css.indexOf("\n}", start));
  return Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*(#[0-9a-f]+);/gi)].map((m) => [m[1], m[2]]));
};
const dark = block(":root");
const light = block(':root[data-theme="light"]');

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe("theme text colors", () => {
  it.each(FILES)("%s has no fixed light text color", (file) => {
    expect(read(file)).not.toMatch(/#d5dbe8|#c6cddd|#ffb4ab|["']#fff["']/i);
  });

  it("keeps the dark values", () => {
    expect(dark).toMatchObject({
      "--text-soft": "#d5dbe8",
      "--text-row": "#c6cddd",
      "--text-strong": "#fff",
      "--text-error": "#ffb4ab",
      "--text-success": "#3dd6a3",
      "--text-warning": "#ffc857",
      "--on-accent": "#06142b",
    });
  });

  it("reaches 4.5:1 in the light theme", () => {
    const names = ["--text-soft", "--text-row", "--text-strong", "--text-error", "--text-success", "--text-warning"];
    for (const name of names) {
      for (const bg of ["--bg", "--surface", "--surface-2", "--nav-active"]) {
        expect(contrast(light[name], light[bg]), `${name} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(contrast(light["--on-accent"], light["--accent"])).toBeGreaterThanOrEqual(4.5);
  });
});
