// resume.ts
//
// The RESUME text handed to a chat that continues a cell already on a branch.

import type { GitHubApi, Snapshot } from "./api.ts";
import { RULES } from "./protocol.ts";
import { RUN_TITLE_RE } from "./plan.ts";
import { parseTrailers, stewardNote, subjectOf } from "./trailers.ts";
import { FOOTER_MIN_BYTES, biggest, loadLedger, type LedgerKv } from "./readledger.ts";
import { branchOf, cellYaml, short, type Loaded } from "./common.ts";
import { amendmentsOf, withAmendments, type Amendment } from "./selfheal.ts";

export async function resumeText(api: GitHubApi, repo: string, snap: Snapshot, plan: Loaded, id: string, tip: string, attempt?: number, kv?: LedgerKv): Promise<string> {
  const b = snap.branches[branchOf(id)];
  // The new lock commit is not in the snapshot: the caller passes its attempt; without it, show the old tip's attempt.
  const n = attempt ?? (b ? parseTrailers(b.message).attempt : 0);
  let files: string[] = [];
  try {
    files = await api.changedFiles(repo, plan.cfg.main_branch, branchOf(id));
  } catch {
    /* the list is a convenience */
  }
  let prLine = "";
  try {
    const pr = await api.findPr(repo, branchOf(id));
    if (pr && pr.state === "open" && !pr.merged) {
      const runs = (await api.workflowRuns(repo, "cell-gate.yml", 30)).filter((r) => RUN_TITLE_RE.exec(r.displayTitle || "")?.[1] === id);
      runs.sort((x, y) => Date.parse(y.createdAt) - Date.parse(x.createdAt));
      const r = runs[0];
      prLine = `\nPR #${pr.number} open; newest gate run: ${r ? `${r.status}/${r.conclusion ?? "running"}` : "none yet"} (call ci_result)`;
    }
  } catch {
    /* the line is a convenience */
  }
  // The newest steward note on this branch goes right under the header: the Steward wrote it for whoever continues the cell.
  let noteLine = "";
  try {
    for (const c of (await api.branchCommits(repo, branchOf(id), 1, 20)) ?? []) {
      const t = stewardNote(c.message);
      if (t !== null) {
        noteLine = `STEWARD NOTE (written for you by the Steward, read it first): ${t}\n`;
        break;
      }
    }
  } catch {
    /* the note is a convenience */
  }
  // Every steward and heal note of the branch is binding: it goes right after the goal for every chat that continues the cell.
  let amendments: Amendment[] = [];
  try {
    amendments = await amendmentsOf(api, repo, id);
  } catch {
    /* the amendments are a convenience */
  }
  // Last commit: its subject and next: trailer only. The attempt: and req: trailers are never printed (the header is the single source).
  const trl = parseTrailers(b?.message ?? "");
  let last = `Last commit: ${subjectOf(b?.message ?? "")}${trl.next ? `\nnext: ${trl.next}` : ""}${trl.know ? `\nknow: ${trl.know}` : ""}`;
  // What earlier chats of this cell already read (C-113 ledger): only from 8 KB on, never an error.
  if (kv) {
    try {
      const led = await loadLedger(kv, repo, id);
      if (led && led.bytes >= FOOTER_MIN_BYTES) {
        const changed = new Set(files);
        const total = Object.keys(led.files).length;
        const top = biggest(led, 8);
        const items = top.map((f) => `${f.path} ${Math.max(1, Math.round(f.bytes / 1024))} KB${changed.has(f.path) ? " (changed)" : ""}`);
        const rest = total - top.length;
        last += `\nREAD BEFORE by earlier chats of this cell: ${items.join(", ")}${rest > 0 ? `, +${rest} more` : ""}; files you already changed are marked (changed). Do not re-read these in full: use know: and read only the ranges your next step needs.`;
      }
    } catch {
      /* the line is a convenience */
    }
  }
  const shown = files.slice(0, 30).join(", ") + (files.length > 30 ? ", ..." : "");
  return (
    `RESUME ${id} base=${short(tip)} repo=${repo} on ${branchOf(id)}${n > 0 ? ` attempt ${n}/${plan.cfg.max_attempts ?? 3}` : ""}. ${last}\n` +
    `${noteLine}Files already changed (${files.length}): ${shown || "none"}${prLine}\n\n${withAmendments(cellYaml(plan.cells[id]), amendments)}\n\n${RULES}`
  );
}
