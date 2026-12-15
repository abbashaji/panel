import { test } from "node:test";
import assert from "node:assert/strict";
import { OWNER_GRANT, identityOf, canWork } from "../src/auth.ts";

test("owner grant unchanged: name owner, all repos, including old empty-props grants", () => {
  for (const g of [OWNER_GRANT, {}]) {
    assert.equal(identityOf(g), "owner");
    assert.equal(canWork(g, "abbashaji/panel"), true);
    assert.equal(canWork(g, "someone/else"), true);
  }
});

test("scope check", () => {
  const g = { name: "sara", repos: ["abbashaji/panel"] };
  assert.equal(identityOf(g), "sara");
  assert.equal(canWork(g, "abbashaji/Panel"), true);
  assert.equal(canWork(g, "abbashaji/founder"), false);
  assert.equal(canWork({ name: "sara", repos: ["*"] }, "abbashaji/panel"), false);
});

test("malformed grants are denied", () => {
  for (const g of [null, undefined, { name: "sara" }, { repos: ["a/b"] }]) {
    assert.equal(canWork(g, "a/b"), false);
    assert.throws(() => identityOf(g));
  }
});
