// Phase 1 acceptance drill (docs/v2/design-brief.md section 8, phase 1 'Done when'). In-memory fakes, end to end.
import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

import { acceptedTargets, blobSha, parseApproval } from "../src/approvals.ts";
import { canWork, identityOf } from "../src/auth.ts";
import { createInvites } from "../src/invites.ts";
import type { InviteStore } from "../src/invites.ts";
import { approveArtifact } from "../src/owner_actions.ts";
import type { OwnerActionsClient } from "../src/owner_actions.ts";
import { staticCheck } from "../engine/gate_core.ts";
import { git } from "../engine/io.ts";
import { buildServer } from "../src/tools.ts";
import type { Env } from "../src/tools.ts";
import { FakeGitHub } from "./fakegh.ts";

const CONFIG = `project: demo
approvers: [owner]
artifact_kinds:
  intent: { dir: intents, id: I, approval: owner }
  plan: { dir: plans, id: W, approval: owner, on_approve: publish }
  decision: { dir: decisions, id: D, approval: owner }
`;
const DECISION_PATH = "decisions/D-001.md";
const DECISION = `---
id: D-001
kind: decision
title: One gate implementation
rule: The gate is written once, in TypeScript.
---
We keep a single implementation of the gate rules.
`;
const NOW = () => new Date("2026-12-16T10:00:00Z");

/** An in-memory main branch behind the owner actions client. */
function fakeMain(initial: Record<string, string>) {
  const files = new Map(Object.entries(initial));
  let head = "h0";
  let n = 0;
  const client: OwnerActionsClient = {
    async readFile(path) {
      return files.get(path) ?? null;
    },
    async listTree() {
      const entries = [];
      for (const [path, text] of files) entries.push({ path, sha: await blobSha(text), type: "blob" as const });
      return { head, entries };
    },
    async commitFiles(batch, _message, parent) {
      if (parent !== head) throw new Error("main moved");
      for (const f of batch) files.set(f.path, f.content);
      head = `h${++n}`;
      return { sha: head };
    },
  };
  return { files, client };
}

async function approveDecision() {
  const main = fakeMain({ "blueprint.yaml": CONFIG, [DECISION_PATH]: DECISION });
  const blob = await blobSha(DECISION);
  const result = await approveArtifact(main.client, { target: DECISION_PATH, blob, verdict: "approve", by: "owner" }, { now: NOW });
  assert.ok(result.ok, result.ok ? "" : `${result.code}: ${result.message}`);
  return { ...main, blob, result };
}

test("approving a decision marks it accepted, and an edit un-accepts it", async () => {
  const { files, blob, result } = await approveDecision();
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.equal(result.path, "approvals/A-0001.yaml");
  assert.deepEqual(acceptedTargets({ [DECISION_PATH]: blob }, []), []);
  const record = parseApproval(files.get(result.path) ?? "").approval;
  assert.ok(record);
  if (!record) return;
  assert.equal(record.verdict, "approve");
  assert.deepEqual(acceptedTargets({ [DECISION_PATH]: blob }, [record]), [DECISION_PATH]);
  const edited = await blobSha(DECISION + "edit\n");
  assert.deepEqual(acceptedTargets({ [DECISION_PATH]: edited }, [record]), []);
});

const CELL = `id: C-001
title: drill cell
goal: change files
read: []
allowed_paths:
  - decisions/D-001.md
  - docs/free.md
  - approvals/**
outputs:
  - docs/free.md
acceptance:
  - cmd: "true"
after: []
`;

function write(root: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text, "utf8");
  }
}

/** Problems the gate reports for change() on a cell branch; base is on main and on the trusted side. */
function gate(t: TestContext, base: Record<string, string>, change: (work: string) => void): string[] {
  const dir = mkdtempSync(join(tmpdir(), "phase1-drill-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const trusted = join(dir, "trusted");
  const work = join(dir, "work");
  write(trusted, { "cells/C-001.yaml": CELL, ...base });
  write(work, { "docs/free.md": "free\n", ...base });
  const run = (...args: string[]) =>
    git(work, ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args]);
  run("init", "-q");
  run("add", "-A");
  run("commit", "-q", "-m", "base");
  run("branch", "-q", "base");
  run("checkout", "-q", "-b", "cell/C-001");
  change(work);
  run("add", "-A");
  run("commit", "-q", "-m", "work");
  return staticCheck(trusted, work, "cell/C-001", "cell(C-001): x", "base").problems;
}

test("the gate rejects a change to an approved path or to approvals/", async (t) => {
  const { files } = await approveDecision();
  const base = { [DECISION_PATH]: DECISION, "approvals/A-0001.yaml": files.get("approvals/A-0001.yaml") ?? "" };
  assert.deepEqual(gate(t, base, (w) => write(w, { "docs/free.md": "free again\n" })), []);
  assert.deepEqual(gate(t, base, (w) => write(w, { [DECISION_PATH]: DECISION + "edit\n" })), [
    `approved file changed: ${DECISION_PATH} (approval A-0001)`,
  ]);
  assert.deepEqual(gate(t, base, (w) => write(w, { "approvals/A-0002.yaml": "id: A-0002\n" })), [
    "approval records are owner-only: approvals/A-0002.yaml",
  ]);
});

test("no connector tool schema or description contains admin_key", () => {
  const seen = new Map<string, any>();
  const proto = McpServer.prototype as any;
  const original = proto.registerTool;
  proto.registerTool = function (this: unknown, name: string, config: any, cb: unknown) {
    seen.set(name, config);
    return original.call(this, name, config, cb);
  };
  try {
    buildServer({ GITHUB_TOKEN: "t", DEFAULT_REPO: "o/r", ADMIN_TOKEN: "k" } as Env, () => new FakeGitHub());
  } finally {
    proto.registerTool = original;
  }
  assert.ok(seen.size > 0);
  for (const [name, def] of seen) {
    const schema = JSON.stringify(z.toJSONSchema(z.object(def.inputSchema)));
    assert.ok(!schema.includes("admin_key"), `${name}: input schema`);
    assert.ok(!String(def.description).includes("admin_key"), `${name}: description`);
  }
});

function memoryKv(): InviteStore {
  const m = new Map<string, string>();
  return {
    get: async (k) => m.get(k) ?? null,
    put: async (k, v) => {
      m.set(k, v);
    },
    list: async ({ prefix }) => ({
      keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })),
      list_complete: true,
    }),
  };
}

test("an invite yields a grant with the teammate's name and repo scope", async () => {
  const invites = createInvites(memoryKv());
  const token = await invites.createInvite("sara", ["abbashaji/panel"]);
  const grant = await invites.redeemInvite(token);
  assert.deepEqual(grant, { name: "sara", repos: ["abbashaji/panel"] });
  assert.equal(identityOf(grant), "sara");
  assert.equal(canWork(grant, "abbashaji/panel"), true);
  assert.equal(canWork(grant, "abbashaji/founder"), false);
  await assert.rejects(() => invites.redeemInvite(token), /redeemed/);
});
