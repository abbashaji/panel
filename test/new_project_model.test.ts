import assert from "node:assert/strict";
import { test } from "node:test";
import { buildBody, counterText, IDEA_LIMIT_BYTES, ideaBytes, ideaProblem, isRepoFormat, isValid, readResponse, repoProblem } from "../web/src/inbox/new_project_model.ts";

test("repository format is owner/name", () => {
  for (const ok of ["abbashaji/panel", "a/b", "my-org/my.repo_1"]) assert.equal(isRepoFormat(ok), true, ok);
  for (const bad of ["", "panel", "a/b/c", "/b", "a/", "a b/c", "a/b c", "-/..", "a/.", "a/..", "o_w/x"]) assert.equal(isRepoFormat(bad), false, bad);
  assert.equal(repoProblem("  "), "Enter the repository as owner/name.");
  assert.equal(repoProblem("x"), "The repository must look like owner/name.");
  assert.equal(repoProblem(" a/b "), null);
});

test("idea length counts UTF-8 bytes", () => {
  assert.equal(ideaBytes("abc"), 3);
  assert.equal(ideaBytes("é"), 2);
  assert.equal(ideaBytes("€"), 3);
  assert.equal(ideaBytes("😀"), 4);
  assert.equal(counterText("é"), "2 / 4096 bytes");
});

test("idea limit is 4096 bytes", () => {
  assert.equal(IDEA_LIMIT_BYTES, 4096);
  assert.equal(ideaProblem("a".repeat(4096)), null);
  assert.match(ideaProblem("a".repeat(4097)) ?? "", /1 bytes too long/);
  assert.equal(ideaProblem("é".repeat(2048)), null);
  assert.notEqual(ideaProblem("é".repeat(2049)), null);
  assert.equal(ideaProblem("   \n"), "Write the idea.");
});

test("isValid needs both fields", () => {
  assert.equal(isValid("a/b", "an idea"), true);
  assert.equal(isValid("a/b", ""), false);
  assert.equal(isValid("ab", "an idea"), false);
});

test("body trims the repository and keeps the idea verbatim", () => {
  const idea = "  line one\n\nline two  ";
  assert.deepEqual(buildBody(" a/b ", idea), { repo: "a/b", idea });
  assert.deepEqual(Object.keys(buildBody("a/b", "x")).sort(), ["idea", "repo"]);
});

test("success is the text OK with the item id", () => {
  assert.deepEqual(readResponse({ status: 200, ok: true, data: { ok: true, result: "OK I-001" } }), { ok: true, itemId: "I-001" });
  assert.deepEqual(readResponse({ status: 200, ok: true, data: { text: "OK installed, item I-007" } }), { ok: true, itemId: "I-007" });
  assert.deepEqual(readResponse({ status: 200, ok: true, data: { result: "OK" } }), { ok: true, itemId: "I-001" });
});

test("errors become one line", () => {
  assert.deepEqual(readResponse({ status: 400, ok: false, data: { message: "idea is too long" } }), { ok: false, message: "idea is too long" });
  assert.deepEqual(readResponse({ status: 400, ok: false, data: {} }), { ok: false, message: "The idea is not valid." });
  assert.deepEqual(readResponse({ status: 401, ok: false, data: {} }), { ok: false, message: "Signed out. Reload and sign in again." });
  assert.deepEqual(readResponse({ status: 502, ok: false, data: { error: "upstream_error" } }), { ok: false, message: "upstream_error" });
  assert.deepEqual(readResponse({ status: 500, ok: false, data: {} }), { ok: false, message: "Request failed (500)." });
  const long = readResponse({ status: 400, ok: false, data: { message: "x".repeat(500) } });
  assert.equal(long.ok === false && long.message.length, 200);
});

test("a 200 without the OK text is not a success", () => {
  assert.equal(readResponse({ status: 200, ok: true, data: {} }).ok, false);
  assert.equal(readResponse({ status: 200, ok: true, data: { result: "INIT_FAILED" } }).ok, false);
  assert.equal(readResponse({ status: 200, ok: false, data: { result: "OK I-001" } }).ok, false);
});
