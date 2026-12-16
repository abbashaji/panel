// go.ts: the start link GET /go/<owner>/<name> (docs/v2/design-brief.md 4.11). It needs no secret and calls nothing,
// so the answer says nothing about whether the repository exists. The target is a constant: no part of the request is copied into it.
import { CONSTANT_PROMPT } from "./prompt.ts";

export const START_URL = `https://claude.ai/new?q=${encodeURIComponent(CONSTANT_PROMPT)}`;

const GO_PATH = /^\/go\/[A-Za-z0-9][A-Za-z0-9-]{0,38}\/(?!\.{1,2}$)[A-Za-z0-9._-]{1,100}$/;

export function goFetch(request: Request): Response {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
  }
  if (!GO_PATH.test(new URL(request.url).pathname)) return new Response("Not found", { status: 404 });
  return Response.redirect(START_URL, 302);
}
