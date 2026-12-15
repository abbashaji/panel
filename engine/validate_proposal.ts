// Validate a proposal directory against the existing plan (docs/v2/proposals.md).
// Usage: node engine/validate_proposal.ts proposals/<wave> [--root .]
// Exit code 0 = OK, 1 = errors, 2 = bad arguments or missing directory.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, isAbsolute, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { parseProposal, validateProposal } from "../src/proposals.ts";

const USAGE = "usage: validate_proposal.ts proposals/<wave> [--root ROOT]";

function isDir(p: string): boolean {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/** Reads the plain files of a directory (not recursive): name -> text. */
function readDirFiles(dir: string, only?: (name: string) => boolean): Record<string, string> {
  const files: Record<string, string> = {};
  if (!isDir(dir)) return files;
  for (const name of readdirSync(dir).sort()) {
    if (only && !only(name)) continue;
    const p = join(dir, name);
    if (!statSync(p).isFile()) continue;
    files[name] = readFileSync(p, "utf8");
  }
  return files;
}

function main(argv: string[]): number {
  let root: string;
  let target: string;
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      options: { root: { type: "string", default: "." } },
      allowPositionals: true,
    });
    root = values.root ?? ".";
    if (positionals.length !== 1) throw new Error("expected exactly one proposal directory");
    target = positionals[0];
  } catch (e) {
    console.error(USAGE);
    console.error(`validate_proposal.ts: error: ${(e as Error).message}`);
    return 2;
  }

  let dir = isAbsolute(target) ? target : join(root, target);
  if (!isDir(dir) && !isAbsolute(target) && isDir(resolve(target))) dir = resolve(target);
  if (!isDir(dir)) {
    console.error(USAGE);
    console.error(`validate_proposal.ts: error: proposal directory not found: ${target}`);
    return 2;
  }

  const wave = basename(resolve(dir));
  const bpPath = join(root, "blueprint.yaml");
  const blueprint = existsSync(bpPath) ? readFileSync(bpPath, "utf8") : null;
  const cellFiles = readDirFiles(join(root, "cells"), (n) => n.startsWith("C-") && n.endsWith(".yaml"));
  const proposal = parseProposal(wave, readDirFiles(dir));
  const { errors, warnings } = validateProposal({ blueprint, cellFiles, proposal });

  for (const w of warnings) console.log("WARN  " + w);
  if (errors.length) {
    for (const e of errors) console.log("ERROR " + e);
    console.log(`INVALID: ${errors.length} error(s)`);
    return 1;
  }
  console.log(`OK: ${wave}, ${proposal.cells.length} cell(s), ${warnings.length} warning(s)`);
  return 0;
}

// exitCode rather than exit(), so that piped output is never cut off.
process.exitCode = main(process.argv.slice(2));
