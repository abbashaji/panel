// outline.test.ts: outlineOf per language, the 5 entry minimum and the 120 entry cap.
import { test } from "node:test";
import assert from "node:assert/strict";
import { outlineOf, OUTLINE_MAX_ENTRIES } from "../src/outline.ts";

test("ts, tsx, js, mjs: export/function/class/interface/type/enum/const at column 0 only", () => {
  const src = [
    "import x from 'y';",
    "export const a = 1;",
    "function b() {",
    "  const inner = 2;",
    "}",
    "async function c() {}",
    "class D {}",
    "interface E {}",
    "type F = string;",
    "enum G { A }",
    "const h = 3;",
    "// export nothing",
    "typeof x;",
    "constructorish();",
  ];
  const want = ["2: export const a = 1;", "3: function b() {", "6: async function c() {}", "7: class D {}", "8: interface E {}", "9: type F = string;", "10: enum G { A }", "11: const h = 3;"];
  for (const ext of ["ts", "tsx", "js", "mjs", "TS"]) assert.deepEqual(outlineOf(`src/a.${ext}`, src), want, ext);
});

test("cs: type declarations and members that start with an access modifier", () => {
  const src = [
    "using System;",
    "namespace N",
    "{",
    "    public class A",
    "    {",
    "        private int x;",
    "        internal void M() { }",
    "        protected string P { get; set; }",
    "        var y = 1;",
    "    }",
    "    sealed class B { }",
    "    record R(int X);",
    "    static partial class C { }",
    "}",
  ];
  assert.deepEqual(outlineOf("App/A.cs", src), [
    "4: public class A",
    "6: private int x;",
    "7: internal void M() { }",
    "8: protected string P { get; set; }",
    "11: sealed class B { }",
    "12: record R(int X);",
    "13: static partial class C { }",
  ]);
});

test("py: class and def with an indent of at most 4", () => {
  const src = ["import os", "class A:", "    def m(self):", "        def inner():", "            pass", "async def f():", "def g():", "    async def h(self):", "x = 1"];
  assert.deepEqual(outlineOf("pkg/mod.py", src), ["2: class A:", "3: def m(self):", "6: async def f():", "7: def g():", "8: async def h(self):"]);
});

test("md: # to #### headings, never inside a code fence", () => {
  const src = ["# Title", "text", "## Two", "```bash", "# not a heading", "```", "### Three", "#### Four", "##### Five", "#hashtag", "## Again"];
  assert.deepEqual(outlineOf("docs/x.md", src), ["1: # Title", "3: ## Two", "7: ### Three", "8: #### Four", "11: ## Again"]);
});

test("yaml and yml: top-level keys only", () => {
  const src = ["# comment", "---", "id: C-1", "title: x", "goal: |", "  nested: no", "list:", "  - a: 1", "- top: no", '"quoted key": 1', "url: http://x"];
  const want = ["3: id: C-1", "4: title: x", "5: goal: |", "7: list:", '10: "quoted key": 1', "11: url: http://x"];
  assert.deepEqual(outlineOf("cells/C-1.yaml", src), want);
  assert.deepEqual(outlineOf(".github/workflows/x.yml", src), want);
});

test("ps1: function definitions, any case", () => {
  const src = ["function Get-A {", "}", "  function Set-B {", "FUNCTION Remove-C {", "Function New-D { }", "$x = 1", "function Test-E($p) {"];
  assert.deepEqual(outlineOf("tools/x.ps1", src), ["1: function Get-A {", "3: function Set-B {", "4: FUNCTION Remove-C {", "5: Function New-D { }", "7: function Test-E($p) {"]);
});

test("other extensions and files without an extension give null", () => {
  const src = Array.from({ length: 50 }, (_, i) => `const x${i} = ${i};`);
  for (const p of ["notes.txt", "Makefile", "a.json", "a.constructor", "dir.ts/file"]) assert.equal(outlineOf(p, src), null, p);
});

test("fewer than 5 entries gives null; exactly 5 gives the outline", () => {
  const four = ["const a = 1;", "const b = 1;", "const c = 1;", "const d = 1;", "  x();"];
  assert.equal(outlineOf("a.ts", four), null);
  const five = [...four, "const e = 1;"];
  assert.deepEqual(outlineOf("a.ts", five), ["1: const a = 1;", "2: const b = 1;", "3: const c = 1;", "4: const d = 1;", "6: const e = 1;"]);
});

test("at most 120 entries, the first ones in file order", () => {
  const src = Array.from({ length: 300 }, (_, i) => `const x${i} = ${i};`);
  const out = outlineOf("big.ts", src)!;
  assert.equal(OUTLINE_MAX_ENTRIES, 120);
  assert.equal(out.length, 120);
  assert.equal(out[0], "1: const x0 = 0;");
  assert.equal(out[119], "120: const x119 = 119;");
});

test("entry text is trimmed and cut at 100 chars; CR of CRLF files is dropped", () => {
  const long = "export const " + "a".repeat(200);
  const src = [long, "export const b = 1;\r", "const c = 1;", "const d = 1;", "const e = 1;"];
  const out = outlineOf("a.ts", src)!;
  assert.equal(out[0], `1: ${long.slice(0, 100)}`);
  assert.equal(out[1], "2: export const b = 1;");
});
