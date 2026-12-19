// Pure view logic of the New project form. No React and no imports, so node can run it directly.

export const IDEA_LIMIT_BYTES = 4096;

export interface NewProjectBody {
  repo: string;
  idea: string;
}

/** The parts of an owner answer this model reads (the same shape as Answer in api.ts). */
export interface RawAnswer {
  status: number;
  ok: boolean;
  data: Record<string, unknown>;
}

export type NewProjectResult = { ok: true; itemId: string } | { ok: false; message: string };

const OWNER_RE = /^[A-Za-z0-9-]{1,39}$/;
const NAME_RE = /^[A-Za-z0-9._-]{1,100}$/;

/** True for the format owner/name. */
export function isRepoFormat(repo: string): boolean {
  const parts = repo.split("/");
  if (parts.length !== 2) return false;
  const [owner, name] = parts;
  return OWNER_RE.test(owner) && NAME_RE.test(name) && name !== "." && name !== "..";
}

/** Length of the idea in UTF-8 bytes. */
export function ideaBytes(idea: string): number {
  return new TextEncoder().encode(idea).length;
}

/** The line that says why the repository is not valid; null when it is. */
export function repoProblem(repo: string): string | null {
  const r = repo.trim();
  if (!r) return "Enter the repository as owner/name.";
  return isRepoFormat(r) ? null : "The repository must look like owner/name.";
}

/** The line that says why the idea is not valid; null when it is. */
export function ideaProblem(idea: string): string | null {
  if (!idea.trim()) return "Write the idea.";
  const n = ideaBytes(idea);
  if (n > IDEA_LIMIT_BYTES) return `The idea is ${n - IDEA_LIMIT_BYTES} bytes too long (limit ${IDEA_LIMIT_BYTES}).`;
  return null;
}

/** The text of the live byte counter. */
export function counterText(idea: string): string {
  return `${ideaBytes(idea)} / ${IDEA_LIMIT_BYTES} bytes`;
}

/** True when the form may be submitted. */
export function isValid(repo: string, idea: string): boolean {
  return repoProblem(repo) === null && ideaProblem(idea) === null;
}

/** The request body of POST /panel/api/new-project. The idea goes verbatim; only the repository is trimmed. */
export function buildBody(repo: string, idea: string): NewProjectBody {
  return { repo: repo.trim(), idea };
}

function textOf(data: Record<string, unknown>): string | null {
  for (const key of ["result", "text", "message"]) {
    const v = data[key];
    if (typeof v === "string" && v) return v;
  }
  return null;
}

/** Reads the answer: success is the text OK with the item id; anything else is an error line. */
export function readResponse(a: RawAnswer): NewProjectResult {
  const text = textOf(a.data);
  if (a.ok && text !== null && /^OK\b/.test(text)) {
    const m = /\bI-\d{3,}\b/.exec(text);
    return { ok: true, itemId: m ? m[0] : "I-001" };
  }
  if (a.status === 401) return { ok: false, message: "Signed out. Reload and sign in again." };
  if (a.status === 400) return { ok: false, message: (text ?? "The idea is not valid.").slice(0, 200) };
  const err = a.data.error;
  const line = text ?? (typeof err === "string" ? err : null);
  return { ok: false, message: line ? line.slice(0, 200) : `Request failed (${a.status}).` };
}
