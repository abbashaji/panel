// protocol_local_test.test.ts: chats test in their own sandbox and never submit on a red preflight.
import { test } from "node:test";
import assert from "node:assert/strict";

import { RULES, SERVER_INSTRUCTIONS } from "../src/protocol.ts";

const lines = RULES.split("\n");

test("RULES tell a chat to test in its own sandbox", () => {
  assert.ok(lines.includes("- Testing: if you can run code and fetch the repo without a secret, after apply_changes clone your cell branch into your sandbox (pull after later commits), run the acceptance commands and fix failures there."));
});

test("RULES keep preflight for chats that cannot test locally and forbid submitting on red", () => {
  assert.ok(lines.includes("- preflight(id) dry-runs CI on your branch: use it only when you cannot test locally. Read ci_result once later; never poll in a loop. Never submit_cell while your latest preflight is red or still running."));
  assert.equal(lines.filter((l) => l.startsWith("- preflight(id)")).length, 1);
  assert.doesNotMatch(RULES, /keep working and read ci_result once later/);
});

test("the Finish line prefers a local test over preflight", () => {
  const finish = lines.find((l) => l.startsWith("- Finish:"));
  assert.ok(finish);
  assert.match(finish, /so test locally \(else preflight\), then fix ALL listed failures/);
});

test("SERVER_INSTRUCTIONS allow git and tests in the sandbox", () => {
  assert.ok(SERVER_INSTRUCTIONS.includes("You write and submit only through these tools; you may run git and tests in your own sandbox to check your branch. "));
  assert.doesNotMatch(SERVER_INSTRUCTIONS, /You never run git or scripts/);
});
