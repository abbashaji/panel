// Static-check parity: every scenario runs tools/cell_gate.py and engine/gate.ts in --mode check and --mode all.
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { test } from "node:test";
import { buildScenario, compare, runBoth } from "./engine_parity_lib.ts";
import type { Spec } from "./engine_parity_lib.ts";

/** A valid cell. Every cell other than C-001 gets its own paths, so parallel cells never overlap. */
function cell(id: string, extra: object = {}): object {
  const dir = id === "C-001" ? "src" : id;
  return {
    id, title: "t", goal: "g", allowed_paths: [`${dir}/**`], outputs: [`${dir}/a.txt`], acceptance: [{ cmd: "true" }],
    ...extra,
  };
}

const one = (extra: object = {}) => ({ "C-001": cell("C-001", extra) });
const OK = { "src/a.txt": "a\n" };
const files = (...paths: string[]): Record<string, string> => Object.fromEntries(paths.map((p) => [p, "x\n"]));

/** Expectations are checked on the Python result, so a broken setup cannot pass as parity. */
interface Scenario extends Partial<Spec> {
  name: string;
  branch?: string;
  title?: string;
  preflight?: boolean;
  /** the exact problem list */
  problems?: (string | RegExp)[];
  has?: string[];
  lacks?: string[];
  timeout?: unknown;
  /** the oracle crashes: exit 1 and nothing on stdout */
  crash?: boolean;
}

const superseded = { ...one({ after: ["C-002"] }), "C-002": cell("C-002"), "C-003": cell("C-003", { supersedes: ["C-002"] }) };
const outside = Array.from({ length: 12 }, (_, i) => `o/f${String(i + 1).padStart(2, "0")}.txt`);

const scenarios: Scenario[] = [
  { name: "clean pass, blueprint.yaml absent", problems: [], timeout: 600 },
  { name: "invalid branch name", branch: "feature/x", problems: ["branch 'feature/x' must be cell/C-NNN"] },
  { name: "branch of a cell not in the plan", branch: "cell/C-999", problems: ["C-999 is not in the plan"] },
  { name: "wrong PR title", title: "wrong", problems: ["PR title must start with 'cell(C-001):'"] },
  { name: "wrong PR title with --preflight", title: "wrong", preflight: true, problems: [] },
  {
    name: "invalid plan: dependency cycle",
    cells: { ...one({ after: ["C-002"] }), "C-002": cell("C-002", { after: ["C-001"] }) },
    problems: [/^plan invalid: dependency cycle: /, "dependencies not merged yet: C-002"],
  },
  { name: "cell already merged", merged: ["cell(C-001): done"], problems: ["C-001 is already merged"] },
  {
    name: "unmerged dependency",
    cells: { ...one({ after: ["C-002"] }), "C-002": cell("C-002") },
    problems: ["dependencies not merged yet: C-002"],
  },
  { name: "superseded dependency satisfied by its superseder", cells: superseded, merged: ["cell(C-003): x"], problems: [] },
  { name: "superseded dependency not satisfied yet", cells: superseded, problems: ["dependencies not merged yet: C-002"] },
  {
    name: "superseded dependency satisfied through a chain",
    cells: { ...superseded, "C-004": cell("C-004", { supersedes: ["C-003"] }) },
    merged: ["cell(C-004): x"],
    problems: [],
  },
  { name: "no files changed", base: OK, changes: {}, problems: ["PR changes no files"] },
  { name: "no files changed with --preflight", changes: {}, preflight: true, problems: [] },
  {
    name: "protected files changed (default list)",
    changes: {
      ...OK,
      ...files(".github/workflows/x.yml", "BLUEPRINT.md", "acceptance/x.txt", "blueprint.yaml", "cells/C-009.yaml",
        "docs/decisions.md", "tools/x.py"),
    },
    has: ["protected file changed: tools/x.py", "protected file changed: docs/decisions.md"],
  },
  {
    name: "protected_paths from blueprint.yaml",
    blueprint: 'protected_paths: ["secret/**"]\n',
    changes: { ...OK, ...files("secret/k.txt") },
    problems: ["protected file changed: secret/k.txt"],
  },
  {
    name: "file outside allowed_paths",
    changes: { ...OK, ...files("other/x.txt") },
    problems: ["outside allowed_paths: other/x.txt"],
  },
  {
    name: "allowed_paths with glob and directory patterns",
    cells: one({ allowed_paths: ["src/", "lib/*.ts", "notes/**/*.md", "test/t_?.txt"] }),
    changes: {
      ...OK,
      ...files("src/deep/x.txt", "lib/a.ts", "lib/sub/b.ts", "notes/a.md", "notes/x/y/b.md", "test/t_1.txt", "test/t_12.txt"),
    },
    has: ["outside allowed_paths: test/t_12.txt"],
    lacks: ["outside allowed_paths: src/deep/x.txt", "outside allowed_paths: lib/a.ts"],
  },
  { name: "missing output", cells: one({ outputs: ["src/a.txt", "src/b.txt"] }), problems: ["missing output: src/b.txt"] },
  { name: "missing output with --preflight", cells: one({ outputs: ["src/a.txt", "src/b.txt"] }), preflight: true, problems: [] },
  {
    name: "several problems at once: summary line cap",
    title: "oops",
    changes: files(...outside),
    problems: [
      "PR title must start with 'cell(C-001):'",
      ...outside.map((p) => `outside allowed_paths: ${p}`),
      "missing output: src/a.txt",
    ],
  },
  {
    name: "cell with no acceptance commands",
    cells: one({ acceptance: undefined }),
    problems: ["plan invalid: C-001: missing 'acceptance'"],
  },
  {
    name: "yaml parse error in one cell file",
    cells: { ...one(), "C-002": "id: C-002\ntitle: [unclosed\n" },
    problems: ["C-002.yaml: invalid YAML (<parser message>)"],
  },
  {
    name: "cell id differs from its file name",
    cells: { ...one(), "C-002": { ...cell("C-002"), id: "C-007" } },
    problems: ["C-002.yaml: id 'C-007' must equal file name 'C-002'"],
  },
  {
    name: "no cells directory",
    cells: null,
    problems: ["<TMP>/trusted/cells: cells directory not found", "C-001 is not in the plan"],
  },
  { name: "acceptance_timeout_s integer", blueprint: "acceptance_timeout_s: 5\n", problems: [], timeout: 5 },
  { name: "acceptance_timeout_s fraction", blueprint: "acceptance_timeout_s: 1.5\n", problems: [], timeout: 1.5 },
  { name: "acceptance_timeout_s string", blueprint: "acceptance_timeout_s: soon\n", problems: [], timeout: "soon" },
  { name: "acceptance_timeout_s empty", blueprint: "acceptance_timeout_s:\n", problems: [], timeout: null },
  { name: "blueprint.yaml with invalid YAML", blueprint: "protected_paths: [unclosed\n", crash: true },
  { name: "blueprint.yaml that is not a mapping", blueprint: "- a\n- b\n", crash: true },
];

for (const s of scenarios) {
  test(s.name, () => {
    const dirs = buildScenario({
      cells: s.cells === undefined ? one() : s.cells,
      blueprint: s.blueprint,
      base: s.base,
      changes: s.changes ?? OK,
      merged: s.merged,
    });
    try {
      let count = 0;
      for (const mode of ["check", "all"] as const) {
        const [py, ts] = runBoth(dirs, {
          mode,
          branch: s.branch ?? "cell/C-001",
          title: s.title ?? "cell(C-001): t",
          preflight: s.preflight ?? false,
        });
        compare(py, ts);
        if (s.crash) {
          assert.equal(py.code, 1);
          assert.equal(py.stdout, "");
        } else if (mode === "check") {
          assert.equal(py.code, 0, py.stderr);
          assert.ok(py.check, "check.json written");
          const problems = py.check.problems;
          count = problems.length;
          const shown = py.stdout.split("\n").filter((l) => l.startsWith("- ")).length;
          assert.equal(shown, Math.min(count, 10));
          if (s.problems) {
            assert.equal(count, s.problems.length, problems.join("\n"));
            s.problems.forEach((want, i) => {
              if (typeof want === "string") assert.equal(problems[i], want);
              else assert.match(problems[i], want);
            });
          }
          for (const p of s.has ?? []) assert.ok(problems.includes(p), `${p} in ${problems.join("\n")}`);
          for (const p of s.lacks ?? []) assert.ok(!problems.includes(p), p);
          if (s.timeout !== undefined) assert.equal(py.check.timeout, s.timeout);
        } else {
          assert.equal(py.code, count ? 1 : 0, py.stderr);
          assert.match(py.stdout, count ? /^FAIL / : /^PASS .* \(acceptance not run\)\n$/);
        }
      }
    } finally {
      rmSync(dirs.tmp, { recursive: true, force: true });
    }
  });
}
