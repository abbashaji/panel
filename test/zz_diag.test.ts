// TEMPORARY diagnostic (C-162): runs the other test files and names the failing ones in its own test name. Deleted before submit.
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const files = readdirSync(here).filter((f) => f.endsWith(".test.ts") && f !== "zz_diag.test.ts").map((f) => join(here, f));
const nested = process.env.DIAG_NESTED === "1";
const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== "NODE_TEST_CONTEXT")), DIAG_NESTED: "1" };
const r = nested ? { stdout: "" } : spawnSync(process.execPath, ["--test", "--test-reporter=tap", ...files], { encoding: "utf-8", maxBuffer: 1 << 28, env, timeout: 240000 });
const out = String(r.stdout ?? "");
const rows = out.split(String.fromCharCode(10));
const bad: string[] = [];
rows.forEach((row, i) => {
  const m = /^\s*not ok [0-9]+ - (.*)$/.exec(row);
  if (!m) return;
  let why = "";
  for (let j = i + 1; j < Math.min(rows.length, i + 25); j++) {
    const e = /^\s*error: (.*)$/.exec(rows[j]);
    if (e) {
      why = e[1].slice(0, 160);
      break;
    }
  }
  bad.push(`${m[1]} => ${why}`);
});
test(`DIAG ${bad.length} failing: ${bad.join(" | ") || "none"}`, () => {
  if (bad.length) throw new Error("see test name");
});
