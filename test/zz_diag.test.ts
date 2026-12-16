// TEMPORARY diagnostic (C-162): runs a few suites one by one and names the failing tests in its own test name. Deleted before submit.
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const WANT = /^(tools|no_admin_key|adversarial|steward_tools|selfheal_tools|integration|ext|pinned_claim|readledger|protocol_echo|phase1_drill|auth_grants|invites|context|work_queue|kit_engine|parity|sync_ownership|panel_steward|panel_hub|resume_know|resume_steward|signal|steward)[._]/;
const files = readdirSync(here).filter((f) => f.endsWith(".test.ts") && WANT.test(f));
const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== "NODE_TEST_CONTEXT")), DIAG_NESTED: "1" };
const bad: string[] = [];
for (const f of process.env.DIAG_NESTED === "1" ? [] : files) {
  const r = spawnSync(process.execPath, ["--test", "--test-reporter=tap", join(here, f)], { encoding: "utf-8", env, timeout: 60000 });
  const rows = String(r.stdout ?? "").split(String.fromCharCode(10));
  rows.forEach((row, i) => {
    const m = /^\s*not ok [0-9]+ - (.*)$/.exec(row);
    if (!m) return;
    let why = "";
    for (let j = i + 1; j < Math.min(rows.length, i + 25); j++) {
      const e = /^\s*error: (.*)$/.exec(rows[j]);
      if (e) {
        why = e[1].slice(0, 120);
        break;
      }
    }
    bad.push(`${f}: ${m[1].slice(0, 80)} => ${why}`);
  });
  if (r.error) bad.push(`${f}: spawn error ${String(r.error.message).slice(0, 80)}`);
}
test(`DIAG ${bad.length} failing of ${files.length} files: ${bad.join(" | ") || "none"}`, () => {
  if (bad.length) throw new Error(`DIAG ${bad.join(" | ").slice(0, 1500)}`);
});
