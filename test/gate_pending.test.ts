import test from "node:test";
import assert from "node:assert/strict";
import { gatePending, isGatePath, promoteCommands, promoteGate } from "../src/gate_pending.ts";
import type { GatePendingClient } from "../src/gate_pending.ts";

const TAG = "1".repeat(40);
const MAIN = "2".repeat(40);

function mock(options: { files?: string[]; ahead?: number; move?: "ok" | "no" | "throw" } = {}) {
  const compares: [string, string, string[]][] = [];
  const moves: [string, string][] = [];
  const client: GatePendingClient = {
    async compareRefs(base, head, paths) {
      compares.push([base, head, paths]);
      return {
        base_sha: TAG,
        head_sha: MAIN,
        ahead_by: options.ahead ?? 3,
        files: options.files ?? ["engine/gate.ts", "src/plan.ts"],
      };
    },
    async moveTag(tag, sha) {
      moves.push([tag, sha]);
      if (options.move === "throw") throw new Error("Resource not accessible by integration");
      if (options.move === "no") return { ok: false, reason: "forbidden" };
      return { ok: true };
    },
  };
  return { client, compares, moves };
}

test("isGatePath matches the four gate paths only", () => {
  for (const p of ["engine/gate.ts", "engine/sub/x.ts", "src/plan.ts", "package.json", "package-lock.json"]) {
    assert.equal(isGatePath(p), true, p);
  }
  for (const p of ["src/approvals.ts", "engines/x.ts", "docs/package.json", "test/plan.test.ts"]) {
    assert.equal(isGatePath(p), false, p);
  }
});

test("gatePending compares the gate tag with main and reports the gate files", async () => {
  const { client, compares } = mock({ files: ["src/plan.ts", "engine/gate.ts", "README.md", "engine/gate.ts"] });
  const state = await gatePending(client);
  assert.deepEqual(state, {
    tag_sha: TAG,
    main_sha: MAIN,
    changed_files: ["engine/gate.ts", "src/plan.ts"],
    ahead: 3,
    pending: true,
  });
  assert.deepEqual(compares[0][0], "gate");
  assert.deepEqual(compares[0][1], "main");
  assert.deepEqual(compares[0][2], ["engine/", "src/plan.ts", "package.json", "package-lock.json"]);
});

test("nothing is pending when only other files changed", async () => {
  const state = await gatePending(mock({ files: ["README.md"], ahead: 7 }).client);
  assert.equal(state.pending, false);
  assert.equal(state.ahead, 0);
  assert.deepEqual(state.changed_files, []);
});

test("promoteGate moves the tag when main is still the reviewed sha", async () => {
  const { client, moves } = mock();
  const result = await promoteGate(client, MAIN);
  assert.deepEqual(result, { ok: true, tag: "gate", sha: MAIN });
  assert.deepEqual(moves, [["gate", MAIN]]);
});

test("promoteGate refuses when main moved since the review", async () => {
  const { client, moves } = mock();
  const result = await promoteGate(client, "3".repeat(40));
  assert.equal(result.ok, false);
  assert.equal(result.ok ? "" : result.code, "main_moved");
  assert.equal(result.ok ? "" : result.main_sha, MAIN);
  assert.equal(moves.length, 0);
});

test("promoteGate refuses when there is nothing to promote", async () => {
  const { client, moves } = mock({ files: ["README.md"] });
  const result = await promoteGate(client, MAIN);
  assert.equal(result.ok ? "" : result.code, "nothing_pending");
  assert.equal(moves.length, 0);
});

test("promoteGate refuses a malformed sha without calling the client", async () => {
  const { client, compares, moves } = mock();
  const result = await promoteGate(client, "main");
  assert.equal(result.ok ? "" : result.code, "bad_request");
  assert.equal(compares.length + moves.length, 0);
});

test("a refusing client gives the owner the two git commands", async () => {
  for (const move of ["no", "throw"] as const) {
    const { client } = mock({ move });
    const result = await promoteGate(client, MAIN);
    assert.equal(result.ok, false);
    if (result.ok) continue;
    assert.equal(result.code, "refused");
    assert.deepEqual(result.instructions, [`git tag -f gate ${MAIN}`, `git push -f origin gate`]);
  }
});

test("promoteCommands are the commands of the phase 0 report", () => {
  assert.deepEqual(promoteCommands(MAIN), [`git tag -f gate ${MAIN}`, "git push -f origin gate"]);
});
