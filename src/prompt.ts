// prompt.ts: the constant prompt and the NO_CLAIM answer (docs/v2/design-brief.md 4.11).
// One exported place: every route (launcher, start link, project instructions, Team page) reads the prompt from here.

export const CONSTANT_PROMPT = "Call next_work and follow it.";

/** What a tool that acts on a claimed cell answers when the caller holds no claim. */
export const NO_CLAIM_TEXT = "NO_CLAIM: call next_work";
