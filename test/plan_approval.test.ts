import { test } from "node:test";
import assert from "node:assert/strict";
import { handleOwnerRoute } from "../src/panel/owner_routes.ts";
import { COOKIE, makeSession } from "../src/panel/auth.ts";
import { blobSha, parseApproval, serialiseApproval } from "../src/approvals.ts";
import { engineOptions } from "../src/tools.ts";
import { KIT_FILES } from "../src/kit.ts";
import { FakeGitHub } from "./fakegh.ts";

const REPO = "o/r";
const ADMIN = "k3y-Zq9-unique-admin-secret";
const PATH = "/panel/api/approvals";
const env: any = { PANEL_TOKEN: "pw", ADMIN_TOKEN: ADMIN, ALLOWED_REPOS: REPO, GITHUB_TOKEN: "x" };

class Fake extends FakeGitHub {
  async listTree(_repo: string, ref: string): Promise<any> {
    const head = this.refs.get(ref)!;
    const files = this.trees.get(this.commits.get(head)!.tree)!;
    const entries = [];
    for (const [path, c] of Object.entries(files)) entries.push({ path, sha: await blobSha(c), type: "blob" });
    return { head, entries };
  }
}

const cellYaml = (id: string) =>
  `id: ${id}\ntitle: Cell ${id}\ngoal: |\n  Do ${id}.\nallowed_paths:\n  - src/f${id.slice(2)}.ts\noutputs:\n  - src/f${id.slice(2)}.ts\nacceptance:\n  - cmd: node --test test/f.test.ts\n`;
const INTENT = "---\nid: I-001\nkind: intent\ntitle: A thing\n---\nDo a thing.\n";
const planYaml = (assumes = "[]", id = "C-002") =>
  `id: W-001\nkind: plan\nintent: I-001\ncontinues: false\nassumes: ${assumes}\ncells:\n  - id: ${id}\n    title: First\n    goal: Do it.\n    read: [README.md]\n    allowed_paths: [src/new.ts]\n    outputs: [src/new.ts]\n    acceptance:\n      - cmd: node --test test/new.test.ts\n`;
const TARGET = "plans/W-001.yaml";

async function setup(plan = planYaml(), accepted = true): Promise<Fake> {
  const fake = new Fake();
  const files: Record<string, string> = {
    "blueprint.yaml": KIT_FILES["blueprint.yaml"] as string,
    "cells/C-001.yaml": cellYaml("C-001"),
    "intents/I-001.md": INTENT,
    [TARGET]: plan,
  };
  if (accepted) {
    files["approvals/A-0001.yaml"] = serialiseApproval({ id: "A-0001", target: "intents/I-001.md", blob: await blobSha(INTENT), kind: "intent", verdict: "approve", by: "owner", at: "2026-10-30T09:00:00Z", note: "" });
  }
  fake.commit("main", files, "setup");
  return fake;
}

async function post(fake: Fake, over: Record<string, unknown> = {}): Promise<{ status: number; body: any }> {
  const target = (over.target as string) ?? TARGET;
  const b = { repo: REPO, target, blob: await blobSha(fake.file("main", target)!), verdict: "approve", admin_key: ADMIN, ...over };
  const req = new Request(`https://x.test${PATH}`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: `${COOKIE}=${await makeSession(env)}` },
    body: JSON.stringify(b),
  });
  const res = (await handleOwnerRoute(req, env, PATH, { api: fake, opts: engineOptions(env) }))!;
  return { status: res.status, body: await res.json() };
}

const record = (f: Fake, id: string) => parseApproval(f.file("main", `approvals/${id}.yaml`) ?? "").approval;

test("approving an intent writes an approval record", async () => {
  const fake = await setup(planYaml(), false);
  const r = await post(fake, { target: "intents/I-001.md" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(record(fake, "A-0001")?.verdict, "approve");
});

test("approving a plan commits the cells and the record in ONE commit", async () => {
  const fake = await setup();
  const before = fake.refs.get("main");
  const r = await post(fake);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(fake.file("main", "cells/C-002.yaml"));
  assert.equal(record(fake, "A-0002")?.kind, "plan");
  assert.equal(record(fake, "A-0002")?.target, TARGET);
  assert.equal(fake.commits.get(fake.refs.get("main")!)!.parent, before);
  assert.equal(fake.callCount("commitFiles"), 1);
  assert.equal(r.body.commit, fake.refs.get("main"));
});

test("the key is required again and checked before anything is read", async () => {
  const fake = await setup();
  for (const k of [undefined, "", "wrong"]) {
    const r = await post(fake, { admin_key: k });
    assert.deepEqual(r, { status: 403, body: { error: "forbidden" } });
  }
  assert.equal(fake.calls.length, 0);
});

test("a stale blob sha is refused", async () => {
  const fake = await setup();
  const r = await post(fake, { blob: "a".repeat(40) });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, "blob_mismatch");
  assert.equal(fake.callCount("commitFiles"), 0);
});

test("validatePlan runs against current main: unaccepted assumption, taken id, unaccepted intent", async () => {
  for (const fake of [await setup(planYaml("[D-009]")), await setup(planYaml("[]", "C-001")), await setup(planYaml(), false)]) {
    const r = await post(fake);
    assert.equal(r.status, 422, JSON.stringify(r.body));
    assert.equal(r.body.code, "invalid_artifact");
    assert.equal(fake.callCount("commitFiles"), 0);
  }
});

test("main moving before the commit is refused", async () => {
  const fake = await setup();
  const snapshot = fake.snapshot.bind(fake);
  let n = 0;
  fake.snapshot = async (repo, branch, pages) => {
    if (++n === 2) fake.commit("main", { "docs/x.md": "x" }, "someone else");
    return snapshot(repo, branch, pages);
  };
  const r = await post(fake);
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(fake.file("main", "cells/C-002.yaml"), undefined);
  assert.equal(fake.file("main", "approvals/A-0002.yaml"), undefined);
});

test("rejecting a plan writes verdict reject with the note and publishes nothing", async () => {
  const fake = await setup();
  const r = await post(fake, { verdict: "reject", note: "split the cell" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(record(fake, "A-0002")?.verdict, "reject");
  assert.equal(record(fake, "A-0002")?.note, "split the cell");
  assert.equal(fake.file("main", "cells/C-002.yaml"), undefined);
});

test("rejecting a plan needs a note", async () => {
  const fake = await setup();
  assert.equal((await post(fake, { verdict: "reject" })).status, 400);
});

test("rejecting an intent writes a reject record", async () => {
  const fake = await setup(planYaml(), false);
  const r = await post(fake, { target: "intents/I-001.md", verdict: "reject", note: "too broad" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(record(fake, "A-0001")?.verdict, "reject");
});

test("the key is never logged, echoed or committed", async () => {
  const fake = await setup();
  const logged: string[] = [];
  const saved = { log: console.log, warn: console.warn, error: console.error, info: console.info };
  for (const k of Object.keys(saved) as (keyof typeof saved)[]) console[k] = (...a: unknown[]) => void logged.push(a.map(String).join(" "));
  let r;
  try {
    r = await post(fake, { verdict: "reject", note: `oops ${ADMIN}` });
  } finally {
    Object.assign(console, saved);
  }
  assert.equal(r.status, 200);
  assert.ok(!JSON.stringify([logged, r.body, fake.file("main", "approvals/A-0002.yaml")]).includes(ADMIN));
});
