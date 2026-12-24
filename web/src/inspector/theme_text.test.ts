import { describe, expect, it } from "vitest";
// @ts-ignore node types are not part of the web build
import { readFileSync } from "node:fs";

// @ts-ignore vitest runs with web/ as the working directory
const root: string = process.cwd();
const read = (path: string): string => readFileSync(`${root}/src/${path}`, "utf8");

const FILES = ["inspector/CellDetails.tsx", "inspector/parts.tsx", "inspector/index.tsx", "launch/AutoSendHelp.tsx"];

const css = read("theme.css");
const block = (selector: string): Record<string, string> => {
  const start = css.indexOf(`${selector} {`);
  const body = css.slice(start, css.indexOf("\n}", start));
  return Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*(#[0-9a-fA-F]{3,6});/g)].map((m) => [m[1], m[2].toLowerCase()]));
};
const dark = block(":root");
const light = block(':root[data-theme="light"]');

const luminance = (hex: string): number => {
  const h = hex.length === 4 ? hex.replace(/[0-9a-f]/g, "$&$&") : hex;
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe("light theme text", () => {
  it.each(FILES)("%s has no fixed light text colors", (file) => {
    expect(read(file)).not.toMatch(/#(E8ECF5|C6CDDD|A9B2C6|9AA3B8|8A93A8|FFC857|FFB4AB|C792FF)/i);
  });

  it("keeps the dark values of the added tokens", () => {
    expect(dark["--on-danger"]).toBe("#1a0b09");
    expect(dark["--button-border"]).toBe("#33405e");
    expect(dark["--text-needs-human"]).toBe("#c792ff");
  });

  it("reaches 4.5:1 for text on light backgrounds", () => {
    const names = ["--text", "--text-row", "--muted", "--muted-2", "--muted-3", "--text-warning", "--text-error", "--text-needs-human", "--accent"];
    const status = Object.keys(light).filter((k) => k.startsWith("--status-text-"));
    for (const name of [...names, ...status]) {
      expect(contrast(light[name], light["--bg"]), name).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("keeps filled buttons readable in both themes", () => {
    for (const theme of [dark, light]) {
      expect(contrast(theme["--on-accent"], theme["--accent"])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(theme["--on-danger"], theme["--danger"])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(theme["--text"], theme["--surface-2"])).toBeGreaterThanOrEqual(4.5);
    }
  });
});
