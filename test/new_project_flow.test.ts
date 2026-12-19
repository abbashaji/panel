// Flow test (cell C-331), fakes only.
// form body {repo, idea} -> newProject -> one install commit -> gate template -> next_work genesis item -> genesis gate -> second install refused.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { parse as parseYaml } from "yaml";
import { staticCheckAny } from "../engine/genesis_gate.ts";
import { blobSha } from "../src/approvals.ts";
import * as engine from "../src/engine.ts";
import { OWNER_WORDS_HEADING, OWNER_WORDS_MAX_BYTES } from "../src/genesis.ts";
import { buildIntentFile, CELLS_KEEP_PATH, INTENT_PATH, newProject } from "../src/new_project.ts";
import { toolHandlers } from "../src/tools.ts";
import { FakeGitHub } from "./fakegh.ts";

const REPO = "o/r";
const IDEA = "A tool that tracks library loans.\nIt should send reminders by email.\n";
const KIT_MARKER = ".github/blueprint-kit.version";

const dirs: string[] = [];
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

/** The files of the tip of main, path -> text. */
function mainTree(fake: FakeGitHub): Record<string, string> {
  const head = fake.refs.get("main")!;
  return { ...(fake.trees.get(fake.commits.get(head)!.tree) as Record<string, string>) };
}

/** The fake has no listTree of its own; next_work needs one (same patch as test/phase4_genesis_flow.test.ts). */
function patchListTree(fake: FakeGitHub): void {
  (fake as any).listTree = async (_repo: string, ref: string) => {
    const head = fake.refs.get(ref)!;
    const treeOid = fake.commits.get(head)!.tree;
    const entries = await Promise.all(Object.entries(fake.trees.get(treeOid)!).map(async ([path, text]) => ({ path, sha: await blobSha(text as string), type: "blob" as const })));
    return { head, treeOid, entries };
  };
}

/** The fake puts every file directly under cells/ into snap.cellFiles, so cells/.gitkeep would count as a cell and make the plan invalid. Keep only C-NNN.yaml files, as the real loader does. */
function patchSnapshot(fake: FakeGitHub): void {
  const orig = (fake as any).snapshot.bind(fake);
  (fake as any).snapshot = async (...a: unknown[]) => {
    const s = await orig(...a);
    for (const k of Object.keys(s.cellFiles)) if (!/^C-\d{3,}\.ya?ml$/.test(k)) delete s.cellFiles[k];
    return s;
  };
}

/** Runs the genesis gate on real git: main holds `base`, branch genesis/I-001 adds `changes`. */
function gate(base: Record<string, string>, changes: Record<string, string>) {
  const trusted = mkdtempSync(join(tmpdir(), "np-trusted-"));
  const work = mkdtempSync(join(tmpdir(), "np-work-"));
  dirs.push(trusted, work);
  const put = (root: string, set: Record<string, string>) => {
    for (const [p, t] of Object.entries(set)) {
      mkdirSync(dirname(join(root, p)), { recursive: true });
      writeFileSync(join(root, p), t);
    }
  };
  const git = (...a: string[]) => {
    const r = spawnSync("git", ["-C", work, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
  };
  put(trusted, base);
  put(work, base);
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-q", "-m", "base");
  git("checkout", "-q", "-b", "genesis/I-001");
  put(work, changes);
  git("add", "-A");
  git("commit", "-q", "-m", "pr");
  return staticCheckAny(trusted, work, "genesis/I-001", "genesis(I-001): an idea", "main", false);
}

test("form body -> install commit -> genesis item -> genesis gate; a second install is refused", async () => {
  engine.clearPlanCache();
  const fake = new FakeGitHub();
  patchSnapshot(fake);
  patchListTree(fake);
  let n = 0;
  const opts: engine.EngineOptions = { mainBranch: "main", historyPages: 5, now: () => fake.clock, sleep: async (ms) => fake.tick(ms), uuid: () => `u${++n}` };

  // 1. the request body goes to newProject on an empty repository
  const form = JSON.parse(JSON.stringify({ repo: REPO, idea: IDEA }));
  const made = await newProject(fake, { repo: form.repo, idea: form.idea }, { opts });
  assert.equal(made.answer, "OK", made.message);
  assert.equal(made.itemId, "I-001");

  // 2. exactly one commit holds the kit, the intent and cells/.gitkeep
  const installs = [...fake.commits.values()].filter((c: any) => (fake.trees.get(c.tree) as any)?.[INTENT_PATH] !== undefined);
  assert.equal(installs.length, 1, "one install commit");
  const tree = mainTree(fake);
  assert.equal(tree[INTENT_PATH], buildIntentFile(IDEA));
  assert.ok(tree[INTENT_PATH].includes(IDEA), "the idea is verbatim");
  assert.ok(CELLS_KEEP_PATH in tree, "cells/.gitkeep");
  const kit: any = await import("../src/kit.ts");
  const kf: any = kit.KIT_FILES;
  const kitPaths: string[] = kf
    ? Array.isArray(kf) ? kf.map((e: any) => (typeof e === "string" ? e : e.path ?? e[0])) : kf instanceof Map ? [...kf.keys()] : Object.keys(kf)
    : ["blueprint.yaml", "cells/_TEMPLATE.yaml", "docs/decisions.md"];
  for (const p of [...kitPaths, KIT_MARKER]) assert.ok(p in tree, `kit file installed: ${p}`);

  // 3. the gate template in the installed kit starts for cell/, plan/ and genesis/ and merges with --subject
  const gateFiles = Object.entries(tree).filter(([p, t]) => p.startsWith(".github/") && t.includes("startsWith(github.head_ref, 'cell/')"));
  assert.ok(gateFiles.length >= 1, "a workflow starts for cell/");
  for (const [p, t] of gateFiles) {
    assert.ok(t.includes("startsWith(github.head_ref, 'plan/')"), `${p} starts for plan/`);
    assert.ok(t.includes("startsWith(github.head_ref, 'genesis/')"), `${p} starts for genesis/`);
  }
  assert.ok(Object.entries(tree).some(([p, t]) => p.startsWith(".github/") && t.includes("--subject")), "the merge uses --subject");

  // 4. next_work offers the genesis item I-001 for the seeded, unapproved intent
  const env: any = { PANEL_TOKEN: "pw", ADMIN_TOKEN: "k3y-Zq9-unique-admin-secret", ALLOWED_REPOS: REPO, DEFAULT_REPO: REPO, GITHUB_TOKEN: "x" };
  const h = toolHandlers(env, opts, () => fake, { name: "alice", repos: [REPO] });
  engine.clearPlanCache();
  const claim = await h.next_work({});
  assert.ok(claim.startsWith("CLAIMED I-001 base="), claim);
  const base = /base=([0-9a-f]+)/.exec(claim)![1];

  // 5. a genesis change appends an interview below the owner's words and passes the gate
  const settings: any = parseYaml(tree["blueprint.yaml"]) ?? {};
  const context: string[] = Array.isArray(settings.context) ? settings.context.filter((c: unknown) => typeof c === "string") : [];
  const ctxFiles: Record<string, string> = {};
  for (const p of context) if (!(tree[p] ?? "").trim()) ctxFiles[p] = `${p}: notes from the interview\n`;
  const intent = tree[INTENT_PATH];
  const interview = `\n## Interview\n\n1. purpose: lend books and keep track of them\n2. users: a small library\n`;
  const good = { [INTENT_PATH]: intent + interview, ...ctxFiles };
  const ops = Object.entries(good).map(([path, content]) => ({ path, content }));
  const wrote = await h.apply_changes({ cell_id: "I-001", base, message: "genesis", next: "submit", ops });
  assert.ok(wrote.startsWith("ok "), wrote);
  assert.match(await h.submit_cell({ cell_id: "I-001", summary: "s" }), /^PR #\d+ opened/);
  const passed = gate(tree, good);
  assert.deepEqual(passed.problems, []);
  assert.equal(passed.cid, "I-001");

  // 6. a change that edits the owner's words fails
  assert.ok(intent.includes(IDEA.trim()));
  const edited = intent.replace(IDEA.trim(), "Different words from somebody else.");
  assert.notEqual(edited, intent);
  const editedRes = gate(tree, { [INTENT_PATH]: edited + interview, ...ctxFiles });
  assert.ok(editedRes.problems.length > 0, "editing the owner's words must fail");

  // 7. a change that grows the owner's words past the limit fails
  assert.ok(intent.includes(OWNER_WORDS_HEADING));
  const grown = intent.replace(IDEA.trim(), IDEA.trim() + "\n" + "x".repeat(OWNER_WORDS_MAX_BYTES + 1));
  const grownRes = gate(tree, { [INTENT_PATH]: grown + interview, ...ctxFiles });
  assert.ok(grownRes.problems.length > 0, "growing the owner's words past the limit must fail");

  // 8. a second newProject is refused and writes nothing
  const refsBefore = JSON.stringify([...fake.refs.entries()]);
  const commitsBefore = fake.commits.size;
  const again = await newProject(fake, { repo: REPO, idea: "Another idea entirely." }, { opts });
  assert.equal(again.answer, "ALREADY_INITIALIZED", again.message);
  assert.ok(again.message.startsWith("ALREADY_INITIALIZED"), again.message);
  assert.equal(JSON.stringify([...fake.refs.entries()]), refsBefore);
  assert.equal(fake.commits.size, commitsBefore);
  assert.equal(mainTree(fake)[INTENT_PATH], intent);
});
