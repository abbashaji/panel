// Validate the cell graph: cycles, references, path ownership, and parallel path overlaps.
// Port of tools/validate_graph.py (the oracle for output text and exit codes).
// Usage: node engine/validate_graph.ts [--root .] [--waves]
// Exit code 0 = OK, 1 = errors, 2 = bad arguments.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { validate, waves } from "../src/plan.ts";
import { readCells, readConfig } from "./io.ts";

function main(argv: string[]): number {
  let root: string;
  let showWaves: boolean;
  try {
    const { values } = parseArgs({
      args: argv,
      options: { root: { type: "string", default: "." }, waves: { type: "boolean", default: false } },
    });
    root = values.root ?? ".";
    showWaves = values.waves ?? false;
  } catch (e) {
    console.error("usage: validate_graph.ts [--root ROOT] [--waves]");
    console.error(`validate_graph.ts: error: ${(e as Error).message}`);
    return 2;
  }

  const cfg = readConfig(root);
  const dir = join(root, "cells");
  const { cells, errors: loadErrors } = readCells(dir);
  // Deliberate deviation from the Python oracle: a freshly installed repository has no cells
  // (no cells/ directory, or only _TEMPLATE.yaml) and must pass validation on its first push.
  if (Object.keys(cells).length === 0 && (!existsSync(dir) || loadErrors.length === 0)) {
    console.log("OK: 0 cells, 0 warning(s)");
    return 0;
  }
  const result = validate(cells, cfg);
  const errors = [...loadErrors, ...result.errors];

  for (const w of result.warnings) console.log("WARN  " + w);
  if (errors.length) {
    for (const e of errors) console.log("ERROR " + e);
    console.log(`INVALID: ${errors.length} error(s)`);
    return 1;
  }
  console.log(`OK: ${Object.keys(cells).length} cells, ${result.warnings.length} warning(s)`);
  if (showWaves) {
    for (const [level, ids] of Object.entries(waves(cells))) console.log(`wave ${level}: ${ids.join(" ")}`);
  }
  return 0;
}

// exitCode rather than exit(), so that piped output is never cut off.
process.exitCode = main(process.argv.slice(2));
