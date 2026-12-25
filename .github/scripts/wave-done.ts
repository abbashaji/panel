// Prints "true" when every cell is merged or superseded, else "false". main-health uses it to decide on a staging deploy.
// Run from the repository root with the full git history.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { computeState, loadCells, mergedFromSubjects } from "../../src/plan.ts";

// loadCells takes bare file names ("C-001.yaml"), not paths.
const files: Record<string, string> = {};
for (const f of readdirSync("cells")) {
  if (/^C-\d+\.yaml$/.test(f)) files[f] = readFileSync(`cells/${f}`, "utf8");
}
const { cells, errors } = loadCells(files);
// Zero cells would read as "all done": fail instead.
if (errors.length || !Object.keys(cells).length) {
  throw new Error(errors.join("; ") || "no cells loaded");
}
const log = execFileSync("git", ["log", "--format=%s"], { encoding: "utf8", maxBuffer: 1 << 26 });
console.log(computeState(cells, mergedFromSubjects(log.split("\n")), {}).status === "all_done");
