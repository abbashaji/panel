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
