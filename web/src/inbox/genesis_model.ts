// Pure view logic of the Genesis due card in the Inbox.
import type { PanelInbox } from "../core/types";
import { visible } from "./plan_model";

type GenesisDue = NonNullable<PanelInbox["genesis_due"]>;

export function genesisText(due: GenesisDue): string {
  return `${visible(due.intentId)}: the project has no cells yet. Start a chat to write this intent.`;
}

/** The note of the rejected intent, with hidden characters shown; null when there is none. */
export function genesisNote(due: GenesisDue): string | null {
  return due.rejectNote ? visible(due.rejectNote) : null;
}

/** The existing start link of the repo (the same path the Team page shows). */
export function startPath(repo: string): string {
  return `/go/${repo}`;
}
