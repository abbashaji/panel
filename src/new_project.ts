// new_project.ts
//
// The New project worker action (decision sheet NP-3, NP-4): one install commit holds the kit, the owner's idea in
// intents/I-001.md and cells/.gitkeep. It asks for no admin key and holds no credential beyond the api it is given.

import type { GitHubApi } from "./api.ts";
import { initBlueprint, type EngineOptions } from "./engine.ts";
import { OWNER_WORDS_HEADING, OWNER_WORDS_MAX_BYTES } from "./genesis.ts";

/** The id of the genesis item that next_work offers after a successful install. */
export const INTENT_ID = "I-001";
export const INTENT_PATH = `intents/${INTENT_ID}.md`;
export const CELLS_KEEP_PATH = "cells/.gitkeep";
const KIT_MARKER = ".github/blueprint-kit.version";

export type IdeaCheck = { ok: true; text: string } | { ok: false; message: string };

/** Line endings become \n and nothing else changes. Empty (after trimming) or over 4096 UTF-8 bytes is refused. */
export function validateIdea(text: string): IdeaCheck {
  if (typeof text !== "string") return { ok: false, message: "The idea must be text." };
  const normalised = text.replace(/\r\n?/g, "\n");
  if (normalised.trim() === "") return { ok: false, message: "The idea is empty. Write a few sentences about what the project should do." };
  const size = new TextEncoder().encode(normalised).length;
  if (size > OWNER_WORDS_MAX_BYTES) return { ok: false, message: `The idea has ${size} bytes; the limit is ${OWNER_WORDS_MAX_BYTES} bytes (UTF-8).` };
  return { ok: true, text: normalised };
}

/** Content of intents/I-001.md: front matter, then the idea verbatim under '## Owner's words'. The idea is never in front matter. */
export function buildIntentFile(text: string): string {
  const head = `---\nid: ${INTENT_ID}\nkind: intent\ntitle: Project idea\n---\n\n${OWNER_WORDS_HEADING}\n\n`;
  return head + text + (text.endsWith("\n") ? "" : "\n");
}

export interface NewProjectDeps {
  opts: EngineOptions;
  /** The installer; defaults to initBlueprint. Tests pass a fake. */
  init?: typeof initBlueprint;
}

export interface NewProjectResult {
  answer: "OK" | "INVALID" | "ALREADY_INITIALIZED" | "REFUSED" | "FAILED";
  message: string;
  /** Set on OK: the genesis item that next_work offers. */
  itemId?: string;
}

const README_ONLY = /^README(\.[A-Za-z0-9]+)?$/i;

export async function newProject(api: GitHubApi, args: { repo: string; idea: string }, deps: NewProjectDeps): Promise<NewProjectResult> {
  const { repo } = args;
  const main = deps.opts.mainBranch;
  const idea = validateIdea(args.idea);
  if (!idea.ok) return { answer: "INVALID", message: idea.message };

  // An empty repository may have no root to list; initBlueprint creates its README, so treat that as empty.
  let root: string[] = [];
  try {
    root = (await api.listDir(repo, main, "")) ?? [];
  } catch {
    root = [];
  }
  if (root.includes(".github/")) {
    const marker = (await api.readFiles(repo, main, [KIT_MARKER]))[KIT_MARKER];
    if (marker !== null && marker !== undefined) {
      return { answer: "ALREADY_INITIALIZED", message: `ALREADY_INITIALIZED: ${repo} already holds the kit. New project does not update it; kit updates are done by hand. Nothing was written.` };
    }
  }
  const extras = root.filter((name) => !README_ONLY.test(name));
  if (extras.length > 0) {
    return { answer: "REFUSED", message: `REFUSED: ${repo} holds more than a README (${extras.slice(0, 5).join(", ")}). New project needs an empty repository. Nothing was written.` };
  }

  const file = buildIntentFile(idea.text);
  const init = deps.init ?? initBlueprint;
  const result = await init(api, repo, deps.opts, { extra_files: { [INTENT_PATH]: file, [CELLS_KEEP_PATH]: "" } });
  if (result.startsWith("ALREADY_INITIALIZED")) return { answer: "ALREADY_INITIALIZED", message: result };
  if (!result.startsWith("OK")) return { answer: "FAILED", message: result };

  const back = (await api.readFiles(repo, main, [INTENT_PATH]))[INTENT_PATH];
  if (back !== file) {
    return { answer: "FAILED", message: `FAILED: the install commit is on ${main}, but ${INTENT_PATH} read back from ${main} differs from what was sent. Check the file before going on.` };
  }
  return { answer: "OK", message: `OK ${INTENT_ID}: installed the kit, ${INTENT_PATH} and ${CELLS_KEEP_PATH} in one commit on ${main}.`, itemId: INTENT_ID };
}
