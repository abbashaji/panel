// entry_routes.test.ts (C-163): the start link /go/<owner>/<name>.
import assert from "node:assert/strict";
import { test } from "node:test";
import { AuthHandler } from "../src/auth.ts";
import { CONSTANT_PROMPT } from "../src/prompt.ts";

// An empty env: the route must work without any secret, KV or GitHub access.
const go = (path: string, method = "GET") => AuthHandler.fetch(new Request(`https://w.example${path}`, { method }), {} as any);

test("a valid repo name redirects to claude.ai/new with the constant prompt and nothing else", async () => {
  for (const path of ["/go/o/r", "/go/abbashaji/panel", "/go/Some-Org/no.such_repo-1", "/go/o/.github"]) {
    const res = await go(path);
    assert.equal(res.status, 302, path);
    const to = new URL(res.headers.get("location")!);
    assert.equal(to.origin, "https://claude.ai");
    assert.equal(to.pathname, "/new");
    assert.deepEqual([...to.searchParams], [["q", CONSTANT_PROMPT]]);
  }
});

test("the request's query never reaches the target", async () => {
  const plain = (await go("/go/o/r")).headers.get("location");
  const extra = await go("/go/o/r?q=evil&next=https://evil.example");
  assert.equal(extra.headers.get("location"), plain);
});

test("anything that is not owner/name is 404 without a redirect", async () => {
  const long = "a".repeat(101);
  const bad = ["/go/", "/go/o", "/go/o/", "/go/o/r/", "/go/o/r/x", "/go//r", "/go/-o/r", "/go/o_o/r", "/go/o/r%20x", "/go/o%2Fr", `/go/o/${long}`];
  for (const path of bad) {
    const res = await go(path);
    assert.equal(res.status, 404, path);
    assert.equal(res.headers.get("location"), null, path);
  }
});

test("only GET and HEAD are allowed", async () => {
  assert.equal((await go("/go/o/r", "HEAD")).status, 302);
  const post = await go("/go/o/r", "POST");
  assert.equal(post.status, 405);
  assert.equal(post.headers.get("location"), null);
});
