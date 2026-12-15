import { test } from "node:test";
import assert from "node:assert/strict";

import {
  MAX_PROPOSAL_CELLS,
  PROPOSAL_DIR,
  parseProposal,
  proposalStatus,
  summarizeProposal,
  validateProposal,
} from "../src/proposals.ts";

function cellYaml(id: string, o: { title?: string; after?: string[]; path?: string; extra?: string } = {}): string {
  const path = o.path ?? `src/${id.toLowerCase()}.ts`;
  const after = o.after && o.after.length ? `after:\n${o.after.map((a) => `  - ${a}`).join("\n")}\n` : "";
  return (
    `id: ${id}\ntitle: ${o.title ?? `Cell ${id}`}\ngoal: do ${id}\n${after}` +
    `allowed_paths:\n  - ${path}\noutputs:\n  - ${path.endsWith("/**") ? path.slice(0, -2) + "PLAN.md" : path}\nacceptance:\n  - cmd: node --test test/${id}.test.ts\n${o.extra ?? ""}`
  );
}

const existing: Record<string, string> = { "C-001.yaml": cellYaml("C-001"), "C-002.yaml": cellYaml("C-002") };

function proposalFiles(extra: Record<string, string> = {}, final = false): Record<string, string> {
  return {
    "PROPOSAL.md": `# Wave B\n\nFinal: ${final ? "yes" : "no"}\n\n| id | title |\n|----|-------|\n`,
    "C-003.yaml": cellYaml("C-003"),
    "C-004.yaml": cellYaml("C-004", { title: "Plan wave C", after: ["C-003"], path: "proposals/wave-c/**" }),
    ...extra,
  };
}

function check(files: Record<string, string>, cellFiles = existing) {
  return validateProposal({ blueprint: null, cellFiles, proposal: parseProposal("wave-b", files) });
}

test("constants", () => {
  assert.equal(PROPOSAL_DIR, "proposals");
  assert.equal(MAX_PROPOSAL_CELLS, 12);
});

test("parseProposal reads title, final and cells", () => {
  const p = parseProposal("wave-b", proposalFiles());
  assert.equal(p.wave, "wave-b");
  assert.equal(p.title, "Wave B");
  assert.equal(p.final, false);
  assert.deepEqual(p.cells.map((c) => c.id), ["C-003", "C-004"]);
  assert.deepEqual(p.problems, []);
  assert.equal(parseProposal("w", proposalFiles({}, true)).final, true);
});

test("parseProposal reports a missing PROPOSAL.md", () => {
  const files = proposalFiles();
  delete files["PROPOSAL.md"];
  const p = parseProposal("wave-b", files);
  assert.ok(p.problems.some((x) => x.includes("PROPOSAL.md")));
});

test("parseProposal reports a file not named after its id", () => {
  const p = parseProposal("wave-b", proposalFiles({ "C-005.yaml": cellYaml("C-006") }));
  assert.ok(p.problems.some((x) => x.includes("C-005.yaml") && x.includes("C-006")));
});

test("parseProposal reports an unreadable id", () => {
  const p = parseProposal("wave-b", proposalFiles({ "C-005.yaml": "title: no id here\n" }));
  assert.ok(p.problems.some((x) => x.includes("C-005.yaml") && x.includes("unreadable id")));
  const q = parseProposal("wave-b", proposalFiles({ "C-006.yaml": "id: [unclosed\n" }));
  assert.ok(q.problems.some((x) => x.includes("C-006.yaml")));
});

test("proposalStatus for none, some and all ids existing", () => {
  const ids = ["C-003", "C-004"];
  assert.equal(proposalStatus(ids, ["C-001", "C-002"]), "proposed");
  assert.equal(proposalStatus(ids, ["C-001", "C-003"]), "partial");
  assert.equal(proposalStatus(ids, ["C-003", "C-004", "C-001"]), "published");
});

test("a valid proposal has no errors", () => {
  const r = check(proposalFiles());
  assert.deepEqual(r.errors, []);
});

test("a proposal that duplicates an existing id is refused", () => {
  const r = check(proposalFiles({ "C-002.yaml": cellYaml("C-002", { path: "src/other.ts" }) }));
  assert.ok(r.errors.some((e) => e.includes("C-002") && e.includes("already exists")));
});

test("new ids must be greater than the highest existing id", () => {
  const r = check(proposalFiles({ "C-000.yaml": cellYaml("C-000") }), { ...existing, "C-010.yaml": cellYaml("C-010") });
  assert.ok(r.errors.some((e) => e.includes("greater than the highest existing id")));
});

test("at most 12 cells", () => {
  const files = proposalFiles();
  for (let n = 5; n <= 16; n++) {
    const id = `C-${String(n).padStart(3, "0")}`;
    files[`${id}.yaml`] = cellYaml(id);
  }
  files["C-016.yaml"] = cellYaml("C-016", { title: "Plan wave D", after: ["C-003"], path: "proposals/wave-d/**" });
  const r = check(files);
  assert.ok(r.errors.some((e) => e.includes("exceeds the maximum of 12")));
});

test("last cell must be a Plan wave cell unless final", () => {
  const files = proposalFiles({ "C-004.yaml": cellYaml("C-004", { title: "Last real cell", after: ["C-003"] }) });
  assert.ok(check(files).errors.some((e) => e.includes("Plan wave")));
  const fin = proposalFiles({ "C-004.yaml": cellYaml("C-004", { title: "Last real cell", after: ["C-003"] }) }, true);
  assert.deepEqual(check(fin).errors, []);
});

test("a dependency cycle is reported", () => {
  const files = proposalFiles({
    "C-003.yaml": cellYaml("C-003", { after: ["C-004"] }),
    "C-004.yaml": cellYaml("C-004", { title: "Plan wave C", after: ["C-003"], path: "proposals/wave-c/**" }),
  });
  assert.ok(check(files).errors.some((e) => e.includes("dependency cycle")));
});

test("a protected path is refused", () => {
  const files = proposalFiles({ "C-003.yaml": cellYaml("C-003", { path: "cells/C-099.yaml" }) });
  assert.ok(check(files).errors.some((e) => e.includes("protected path")));
});

test("a cell without acceptance commands is refused", () => {
  const bad = cellYaml("C-003").replace(/acceptance:[\s\S]*$/, "");
  assert.ok(check(proposalFiles({ "C-003.yaml": bad })).errors.some((e) => e.includes("acceptance")));
});

test("problems from parsing become errors", () => {
  const files = proposalFiles();
  delete files["PROPOSAL.md"];
  assert.ok(check(files).errors.some((e) => e.includes("PROPOSAL.md")));
});

test("summarizeProposal lists what the panel shows", () => {
  const s = summarizeProposal(parseProposal("wave-b", proposalFiles()));
  assert.deepEqual(s, [
    {
      id: "C-003",
      title: "Cell C-003",
      after: [],
      outputs: ["src/c-003.ts"],
      allowed_paths: ["src/c-003.ts"],
      commands: ["node --test test/C-003.test.ts"],
    },
    {
      id: "C-004",
      title: "Plan wave C",
      after: ["C-003"],
      outputs: ["proposals/wave-c/PLAN.md"],
      allowed_paths: ["proposals/wave-c/**"],
      commands: ["node --test test/C-004.test.ts"],
    },
  ]);
});
