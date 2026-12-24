// Owner routes of docs/v2/api-wave-b.md. The admin key goes only into a request body; it is never stored.
import type { NewProjectBody } from "./new_project_model";

export interface Answer {
  status: number;
  ok: boolean;
  data: Record<string, unknown>;
}

/** POSTs JSON and reads the whole answer (refusals carry fields such as instructions). */
export async function ownerPost(path: string, body: unknown): Promise<Answer> {
  const res = await fetch(`/panel/api${path}`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return answer(res);
}

/** GETs an owner route; no key is sent. */
export async function ownerGet(path: string): Promise<Answer> {
  return answer(await fetch(`/panel/api${path}`, { credentials: "same-origin" }));
}

async function answer(res: Response): Promise<Answer> {
  let data: Record<string, unknown> = {};
  try {
    const j: unknown = await res.json();
    if (typeof j === "object" && j !== null) data = j as Record<string, unknown>;
  } catch {
    /* not JSON */
  }
  return { status: res.status, ok: res.ok && data.ok !== false, data };
}

/** Creates the project: POST /panel/api/new-project. The route requires the admin key (NP-4). */
export function newProject(body: NewProjectBody, adminKey: string): Promise<Answer> {
  return ownerPost("/new-project", { ...body, admin_key: adminKey });
}

export function failure(a: Answer): string {
  if (a.status === 401) return "Signed out. Reload and sign in again.";
  if (a.status === 403 && a.data.code !== "not_approver") return "Wrong admin key.";
  const text = a.data.message ?? a.data.error;
  return typeof text === "string" ? text.slice(0, 200) : `Request failed (${a.status}).`;
}

export const thrown = (e: unknown): string => (e instanceof Error ? e.message : "Request failed.").slice(0, 200);
