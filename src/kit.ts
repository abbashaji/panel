// The Blueprint Kit that init_blueprint installs. Edited by hand: scripts/embed_kit.py regenerates the old Python kit, do not run it.
// The workflows check the engine out from a git tag (kit parameters KIT_ENGINE_REPO and KIT_ENGINE_TAG) and run
// `node gate/engine/gate.ts`; the plan and the config are read from the default branch. No Python tool is part of the kit.
export const KIT_VERSION = "c4f19d62";
/** Defaults of the kit parameters: the repository and the git tag the engine is checked out from. */
export const KIT_ENGINE_REPO = "abbashaji/panel";
export const KIT_ENGINE_TAG = "gate";

export interface KitParams {
  /** owner/name of the repository holding engine/ (default KIT_ENGINE_REPO) */
  engineRepo?: string;
  /** git tag of that repository the workflows check out (default KIT_ENGINE_TAG) */
  engineTag?: string;
}

const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const TAG_RE = /^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/;

/** The workflow texts below are written with @{{ for the GitHub expression opener and @@ENGINE_REPO@@ / @@ENGINE_TAG@@ for the parameters. */
function render(text: string, repo: string, tag: string): string {
  return text
    .replaceAll("@{{", () => "$" + "{{")
    .replaceAll("@@ENGINE_REPO@@", () => repo)
    .replaceAll("@@ENGINE_TAG@@", () => tag);
}

const CELL_CHECKS = String.raw`name: cell-checks

# Reusable pipeline shared by the PR gate and the preflight dry run.
#
#   plan    static checks against the TRUSTED plan (read from the default branch, never from the PR),
#           and the list of acceptance commands -> one matrix entry per command
#   accept  one job PER acceptance command, all in parallel (up to 4 at a time). Runs the agent's code,
#           so it gets a read-only token, no persisted credentials and no secrets
#   verdict collects every result, writes ONE short output.log (verdict + all failures), and (merge=true)
#           squash-merges the exact commit that was checked. It never runs the agent's code.
#
# Parallelism changes only where commands run, not which ones: the verdict is green only if the static
# checks pass and EVERY acceptance command exited 0. A missing result counts as a failure.
#
# The engine comes from the git tag @@ENGINE_TAG@@ of @@ENGINE_REPO@@. Its dependencies are installed in that checkout
# only, from its lockfile, with --ignore-scripts so that no package lifecycle script runs next to a token.

on:
  workflow_call:
    inputs:
      branch:
        description: cell branch, e.g. cell/C-007
        type: string
        required: true
      sha:
        description: exact commit to check (default is the branch tip)
        type: string
        default: ""
      title:
        description: "PR title (must start with cell(C-NNN):, plan(W-NNN): or genesis(I-NNN):)"
        type: string
        required: true
      pr_number:
        type: string
        default: "0"
      merge:
        description: squash-merge on success
        type: boolean
        default: false
      preflight:
        description: mid-work dry run (skip title, empty-diff and missing-output checks)
        type: boolean
        default: false

permissions:
  contents: read

env:
  DEFAULT_BRANCH: @{{ github.event.repository.default_branch }}

jobs:
  plan:
    runs-on: ubuntu-latest
    permissions:
      contents: read
    outputs:
      matrix: @{{ steps.check.outputs.matrix }}
      runnable: @{{ steps.check.outputs.runnable }}
    steps:
      - name: Trusted checkout (plan and config from the default branch)
        uses: actions/checkout@v4
        with:
          ref: @{{ github.event.repository.default_branch }}
          path: trusted
          persist-credentials: false
      - name: Pinned gate code (tag @@ENGINE_TAG@@, moved only by the owner)
        uses: actions/checkout@v4
        with:
          repository: @@ENGINE_REPO@@
          ref: refs/tags/@@ENGINE_TAG@@
          path: gate
          persist-credentials: false
      - name: Work checkout (the agent's code, untrusted)
        uses: actions/checkout@v4
        with:
          ref: @{{ inputs.sha || inputs.branch }}
          path: work
          fetch-depth: 0
          persist-credentials: false
      - uses: actions/setup-node@v4
        with:
          node-version: "22"
      - name: Engine dependencies (pinned gate checkout)
        run: npm ci --omit=dev --ignore-scripts --no-audit --no-fund
        working-directory: gate
      - name: Static checks
        id: check
        env:
          BRANCH: @{{ inputs.branch }}
          TITLE: @{{ inputs.title }}
          PREFLIGHT_FLAG: @{{ inputs.preflight && '--preflight' || '' }}
        run: |
          node gate/engine/gate.ts --mode check \
            --trusted trusted --work work \
            --branch "$BRANCH" --title "$TITLE" \
            --base-ref "origin/$DEFAULT_BRANCH" $PREFLIGHT_FLAG \
            --check-file out/check.json --github-output "$GITHUB_OUTPUT"
      - uses: actions/upload-artifact@v4
        with:
          name: gate-check
          path: out/check.json

  accept:
    needs: plan
    if: needs.plan.outputs.runnable == 'true'
    runs-on: ubuntu-latest
    timeout-minutes: 30
    permissions:
      contents: read
    strategy:
      fail-fast: false      # every command must report, so the agent sees ALL failures in one round
      max-parallel: 4       # per cell; keep total under your plan's concurrent-job limit
      matrix: @{{ fromJSON(needs.plan.outputs.matrix) }}
    steps:
      - name: Trusted checkout (plan and config from the default branch)
        uses: actions/checkout@v4
        with:
          ref: @{{ github.event.repository.default_branch }}
          path: trusted
          persist-credentials: false
      - name: Pinned gate code (tag @@ENGINE_TAG@@, moved only by the owner)
        uses: actions/checkout@v4
        with:
          repository: @@ENGINE_REPO@@
          ref: refs/tags/@@ENGINE_TAG@@
          path: gate
          persist-credentials: false
      - name: Work checkout (the agent's code, untrusted)
        uses: actions/checkout@v4
        with:
          ref: @{{ inputs.sha || inputs.branch }}
          path: work
          persist-credentials: false
      - uses: actions/download-artifact@v4
        with:
          name: gate-check
          path: check
      - uses: actions/setup-node@v4
        with:
          node-version: "22"
      - name: Engine dependencies (pinned gate checkout)
        run: npm ci --omit=dev --ignore-scripts --no-audit --no-fund
        working-directory: gate
      - name: Project setup (runs inside the work checkout)
        # A project can own this step with .github/blueprint-setup.sh on the default branch (any language).
        # Without it, a Python default applies, so a brand-new repo needs no setup at all.
        run: |
          if [ -f trusted/.github/blueprint-setup.sh ]; then
            # the job's own command, read here (never through GITHUB_OUTPUT) and passed as an environment variable
            ACCEPT_CMD="$(jq -r '.cmds[@{{ matrix.index }}]' check/check.json)"
            export ACCEPT_CMD
            cd work && bash ../trusted/.github/blueprint-setup.sh
          else
            cd work
            python -m pip install -q pytest
            if [ -f requirements.txt ]; then python -m pip install -q -r requirements.txt; fi
            if [ -f pyproject.toml ]; then python -m pip install -q -e . || echo "note: pip install -e . failed; continuing (pythonpath may cover it)"; fi
          fi
      - name: Acceptance command
        run: |
          node gate/engine/gate.ts --mode run-one \
            --check-file check/check.json --work work \
            --index @{{ matrix.index }} --result results/acc-@{{ matrix.index }}.json
      - name: Upload result
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: acc-@{{ matrix.index }}
          path: results/acc-@{{ matrix.index }}.json
          if-no-files-found: ignore

  verdict:
    needs: [plan, accept]
    if: always()
    runs-on: ubuntu-latest
    permissions:
      contents: write        # squash merge
      pull-requests: write   # comment on failure
      actions: write         # re-validate the plan on the default branch after a merge
    env:
      GH_TOKEN: @{{ github.token }}
      PR_NUMBER: @{{ inputs.pr_number }}
      HEAD_SHA: @{{ inputs.sha }}
      PR_TITLE: @{{ inputs.title }}
    steps:
      - name: Trusted checkout (plan and config; the agent's code is never run in this job)
        uses: actions/checkout@v4
        with:
          ref: @{{ github.event.repository.default_branch }}
          path: trusted
          persist-credentials: false
      - name: Pinned gate code (tag @@ENGINE_TAG@@, moved only by the owner)
        uses: actions/checkout@v4
        with:
          repository: @@ENGINE_REPO@@
          ref: refs/tags/@@ENGINE_TAG@@
          path: gate
          persist-credentials: false
      - uses: actions/setup-node@v4
        with:
          node-version: "22"
      - name: Engine dependencies (pinned gate checkout)
        run: npm ci --omit=dev --ignore-scripts --no-audit --no-fund
        working-directory: gate
      - uses: actions/download-artifact@v4
        with:
          name: gate-check
          path: check
      - uses: actions/download-artifact@v4
        with:
          pattern: acc-*
          path: results
          merge-multiple: true
      - name: Aggregate
        id: agg
        continue-on-error: true
        run: |
          node gate/engine/gate.ts --mode aggregate \
            --check-file check/check.json --results-dir results --summary summary/output.log
      - name: Fallback summary if the pipeline itself broke
        if: always()
        run: |
          mkdir -p summary
          if [ ! -s summary/output.log ]; then
            echo "FAIL (gate error): the check pipeline did not produce a result. See the workflow run logs." > summary/output.log
          fi
          cat summary/output.log
      - name: Upload short result
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: test-results
          path: summary/output.log
      - name: Comment failure on the PR
        if: steps.agg.outcome != 'success' && inputs.pr_number != '0'
        run: gh pr comment "$PR_NUMBER" --repo "$GITHUB_REPOSITORY" --body-file summary/output.log || true
      - name: Merge exactly the checked commit
        if: steps.agg.outcome == 'success' && inputs.merge
        run: |
          # --match-head-commit: if the agent pushed again after the check, the merge is refused.
          # Many cells merging at once make GitHub answer "base branch was modified": retry with a random
          # back-off instead of failing (a failed merge used to leave a PASSED but unmerged PR).
          merged=0
          for attempt in 1 2 3 4 5 6; do
            state=$(gh pr view "$PR_NUMBER" --repo "$GITHUB_REPOSITORY" --json state --jq .state || echo UNKNOWN)
            if [ "$state" = "MERGED" ]; then merged=1; break; fi
            if gh pr merge "$PR_NUMBER" --repo "$GITHUB_REPOSITORY" --squash --subject "$PR_TITLE" --delete-branch --match-head-commit "$HEAD_SHA"; then
              merged=1; break
            fi
            echo "merge attempt $attempt failed; retrying"
            sleep $((5 + RANDOM % 15))
          done
          if [ "$merged" != "1" ]; then echo "merge failed after retries"; exit 1; fi
          # Merges made with GITHUB_TOKEN do not trigger push workflows: re-validate the plan explicitly.
          gh workflow run validate-plan.yml --repo "$GITHUB_REPOSITORY" --ref "$DEFAULT_BRANCH" || true
      - name: Fail the job when the gate failed
        if: steps.agg.outcome != 'success'
        run: exit 1
`;

const CELL_GATE = String.raw`name: cell-gate

# Runs for every PR opened from a cell/C-NNN branch. The merge decision is made by cell-checks.yml.
#
# Why pull_request_target: with a plain pull_request trigger the workflow file is taken from the PR branch,
# so an agent could edit .github/workflows/* inside its own PR and run a weaker gate. pull_request_target
# always uses the workflow definition from the BASE branch. The agent's code is only ever checked out as data
# and executed in the accept jobs of cell-checks.yml, which have a read-only token and no secrets.
#
# Edit branches if your default branch is not main.
run-name: gate @{{ github.head_ref }}

on:
  pull_request_target:
    branches: [main]
    types: [opened, synchronize, reopened]

permissions:
  contents: read

concurrency:
  group: cell-gate-@{{ github.event.pull_request.number }}
  cancel-in-progress: true   # a newer push replaces the older check

jobs:
  gate:
    if: (startsWith(github.head_ref, 'cell/') || startsWith(github.head_ref, 'plan/') || startsWith(github.head_ref, 'genesis/')) && github.event.pull_request.head.repo.full_name == github.repository
    permissions:
      contents: write
      pull-requests: write
      actions: write
    uses: ./.github/workflows/cell-checks.yml
    with:
      branch: @{{ github.head_ref }}
      sha: @{{ github.event.pull_request.head.sha }}
      title: @{{ github.event.pull_request.title }}
      pr_number: @{{ format('{0}', github.event.pull_request.number) }}
      merge: true
`;

const CELL_PREFLIGHT = String.raw`name: cell-preflight

# Dry run of the full acceptance pipeline on the current tip of cell/<ID>, WITHOUT a PR and WITHOUT merging.
# An agent starts it mid-work (workflow_dispatch from the connector), keeps working, and reads the short
# result later (artifact "test-results", file output.log). Same checks, same parallel matrix as the real gate,
# except the title, empty-diff and missing-output checks, which only make sense for finished work.
#
# The run title carries the cell id, so next_cell --ci sees that the cell's chat is waiting for CI, not dead.
run-name: preflight @{{ inputs.cell_id }}

on:
  workflow_dispatch:
    inputs:
      cell_id:
        description: "Cell id, e.g. C-007"
        type: string
        required: true

permissions:
  contents: read

concurrency:
  group: preflight-@{{ inputs.cell_id }}
  cancel-in-progress: true   # a newer preflight of the same cell replaces the older one

jobs:
  preflight:
    # The called workflow's verdict job asks for write permissions; a caller must grant at least as much.
    # With merge: false it never merges or comments.
    permissions:
      contents: write
      pull-requests: write
      actions: write
    uses: ./.github/workflows/cell-checks.yml
    with:
      branch: cell/@{{ inputs.cell_id }}
      title: preflight
      merge: false
      preflight: true
`;

const VALIDATE_PLAN = String.raw`name: validate-plan

# The plan must stay a valid DAG. Runs after human merges to main, after the gate's own merges
# (the gate dispatches it, because merges made with GITHUB_TOKEN do not trigger push events), or by hand.
# The engine comes from the git tag @@ENGINE_TAG@@ of @@ENGINE_REPO@@.
on:
  push:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read

jobs:
  validate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: false
      - name: Pinned gate code (tag @@ENGINE_TAG@@, moved only by the owner)
        uses: actions/checkout@v4
        with:
          repository: @@ENGINE_REPO@@
          ref: refs/tags/@@ENGINE_TAG@@
          path: gate
          persist-credentials: false
      - uses: actions/setup-node@v4
        with:
          node-version: "22"
      - run: npm ci --omit=dev --ignore-scripts --no-audit --no-fund
        working-directory: gate
      - run: node gate/engine/validate_graph.ts --root . --waves
`;

// The texts below are written with § for the backtick, which cannot appear inside a template literal.
const BLUEPRINT_MD = String.raw`# BLUEPRINT — agent protocol

You execute exactly ONE cell of a pre-planned build. You have no memory: the repo is the only source of truth. Be terse; tokens are your scarcest resource.

## Start
1. Your prompt is constant: §Call next_work and follow it.§ Call §next_work§ with no arguments: your identity and repository come from your grant. If the owner's prompt names a repository (a line §repo : owner/name§), pass it as §repo§ and work on that repository only. §next_cell(repo)§ stays as an alias (it also takes §cell_id§, §who§ and §wait_seconds§). You only use connector tools; you never run scripts or git commands. Exception: if the owner told you 'you are the Steward', start with §steward_next(repo, admin_key)§ and follow its briefing instead; every other chat starts with §next_work§.
   The reply carries a §PROJECT§ block under its first line: the project's own context files (§context§ in §blueprint.yaml§, at most §context_budget_kb§ KB). Read it before the cell; it is shorter than reading the repo.
   A tool that answers §NO_CLAIM: call next_work§ means you hold no claim: call §next_work§.
2. §ALL_DONE§: reply with that text only, then stop. §NONE_READY ... retry_after§: call §next_cell(wait_seconds=45)§ (the alias takes the wait) again, at most 8 times, then end the turn. Never pick a blocked cell. Never guess.
3. Otherwise you hold the lock on branch §cell/<ID>§. Every commit, §cell_signal heartbeat§ and a running CI workflow for your cell renew it. §RESUME§ = continue from that branch and follow the §next:§ line of its last commit.
4. A cell marked §[critical]§ is on the critical path (short lease): commit after every finished file group, never batch up work. Before one generation you expect to exceed ~5 minutes, call §cell_signal heartbeat§.
5. After §next_work§ (or §next_cell§) returns §CLAIMED§ or §RESUME§, begin your next message with that reply's first line, cut right after §repo=<owner/name>§, verbatim.
6. If a tool reply ends with §LIMIT_WARNING§: commit the current file group, then §submit_cell§ if the cell is complete, else §cell_signal release§ with §next:§, and end your turn. Never call §next_work§ or §next_cell§ again.

## Work
- Read only what the cell names: §read:§ files, plus files you must edit or import. Use line ranges. Do NOT read other cells or the plan.
- §read_files§ shows an outline for files over 400 lines (use start/end; §full:true§ if you must). If you release after reading over 8 KB, add §know:§ (max 600 chars, §path:lines = fact§).
- §inputs[].contract§ is the truth about other cells. §kind: contract§ = code against it with a mock; never wait for or read the provider.
- Write only inside §allowed_paths§. The gate rejects any change to §cells/**§, §blueprint.yaml§, §BLUEPRINT.md§, §tools/**§, §.github/**§, §acceptance/**§, §docs/decisions.md§.
- Do not redesign. If a contract is wrong or impossible: make no workaround; call §cell_signal feedback§ (what, why, proposed fix), then stop.
- Commit early and often with §apply_changes§ (one call = one commit; batch several files per call). A file over ~150 lines is written in several §append§ ops/calls with a commit between. Reply §already applied§ = it went through; continue with the returned base. Pass §repo§ (shown as §repo=...§ in your CLAIMED/RESUME reply) in every tool call. Pass §base§ (the 7-char sha from your last CLAIMED/RESUME/ok reply: it proves you still own the cell) and §next§ (the exact next step). A CONFLICT reply means someone took the cell over: stop at once.

## Token budget
- New file: send full content once. Existing file: send small §old -> new§ edits, never whole files.
- Never paste file contents or diffs into chat.
- If about 60% of your context is used and the cell is not nearly done: call §cell_signal release§ with a §next:§ line, then stop (do not only reply PARTIAL). A fresh chat adopts it at once.

## CI: use it in parallel, never poll it
- §preflight(id)§ runs the full acceptance pipeline on your branch right now, without a PR (all commands in parallel, all failures in one result). Start it as soon as the main files exist, keep working, read §ci_result(id)§ once later.
- §submit_cell§ starts the real gate. Once submitted, CI merges the PR by itself: even if your chat ends, the work is not lost.
- §ci_result(id)§ waits on the server for about 90 s. If it says §PENDING <run>§: do not call it again in a loop. Do other useful work; if there is none, end your turn with §PENDING <ID> run <n>§ and let the user ask again. Your cell stays locked while the run is active.

## Finish
1. Check your work against §outputs§ and §acceptance§ (CI runs acceptance; you cannot).
2. §submit_cell(id, summary)§; the PR title is §cell(<ID>): <title>§.
3. §ci_result(id)§: PASS means CI merges it automatically and you are done. FAIL lists every failure (at most about 30 lines in total). Every push to the open PR re-runs the gate, so §preflight§, then fix ALL of them in ONE §apply_changes§, resubmit (max 2 attempts), otherwise §cell_signal feedback§.
4. Final reply, at most 5 lines: cell id, PASS/FAIL/PENDING, assumptions or deviations, feedback if any.
`;

const BLUEPRINT_YAML = String.raw`# Project-level blueprint config. Agents can never modify this file (protected).
project: my-project
main_branch: main
lease_minutes: 60          # default lease: a cell branch with no commit for this long can be taken over.
                           # A cell can set its own lease_minutes (use 15 for cells other cells wait for).
max_ci_minutes: 45         # a queued/running workflow for the cell keeps the lease alive, but at most this long
bottleneck_threshold: 4    # a cell that this many cells wait for directly is critical (also: chain >= 3 or transitive >= 5)
# critical_lease_minutes: 15   # lease cap for critical cells (skeletons included)
# critical_chain_threshold: 3  # critical if its chain of dependents is this long
# critical_transitive_threshold: 5  # critical if this many cells depend on it, directly or not
# park_max_minutes: 120        # expired non-critical cells are served after fresh ones until idle this long
# max_attempts: 3              # a cell taken over this often becomes needs_split (a human must split it)
max_cell_files: 8          # a cell with more outputs must be split
# context:                     # project files every claim carries in its PROJECT block (your own setting; an update never overwrites it)
#   - docs/charter.md
# context_budget_kb: 16        # upper bound for the PROJECT block, in KB
acceptance_timeout_s: 600  # per acceptance command

# Extra globs that cells may never touch. Always protected, no need to list:
#   cells/**  blueprint.yaml  BLUEPRINT.md  tools/**  .github/**  acceptance/**  docs/decisions.md
protected_paths: []

# Shared files that only ONE cell may touch (lock files, package manifests, route registries).
# Example:  pyproject.toml: C-000
owners: {}
`;

const CELL_TEMPLATE = String.raw`# cells/C-NNN.yaml: one cell = one chat context's worth of work (about 8 files or fewer).
# Cells are IMMUTABLE while the project runs. Status (todo / running / done) is never stored
# here; it is computed from git: branch cell/C-NNN exists = running, "cell(C-NNN):" commit on main = done.
id: C-NNN                      # must equal the file name
title: Short imperative title  # becomes the PR title: "cell(C-NNN): <title>"
type: normal                   # normal | skeleton | integration
priority: 0                    # optional; higher is picked first among ready cells
lease_minutes: 60              # optional; 15 for a cell that many others wait for (a dead chat is replaced sooner)
goal: |
  What this cell delivers, in 2-5 lines. No open design decisions.

inputs:                        # everything needed from other cells, written as CONTRACTS
  - from: C-001
    kind: implementation       # implementation = C-001 must be MERGED first
                               # contract       = start now, code against a mock of the contract
    contract: |
      Exact interface: file path, signatures, schema, error behaviour.
      The agent must not need to read the provider's code.

after: []                      # optional pure ordering with no data flow (e.g. serialize cells that share a file)
# supersedes: [C-00N]          # optional: this cell replaces those cells; they may share allowed_paths with it

provides:                      # interfaces other cells may consume with kind: contract
  - "src/app/x.py: def f(a: int) -> str"

read:                          # tiny list of repo files worth reading first
  - docs/decisions.md

allowed_paths:                 # the ONLY paths this cell may change. Directories end with /**
  - src/app/x.py               # Cells that can run in parallel must not overlap (validator enforces).
  - tests/test_x.py

outputs:                       # concrete files that must exist afterwards (subset of allowed_paths)
  - src/app/x.py
  - tests/test_x.py

acceptance:                    # run by CI, every command must exit 0
  - cmd: "pytest tests/test_x.py -q"

notes: |
  Optional hints and pitfalls.
`;

const DECISIONS_MD = String.raw`# Architecture decisions

Fixed decisions every cell must follow. Agents cannot edit this file (protected); change it yourself, in a normal PR.

- (example) Python 3.12, standard library first, §pytest§ for tests.
- (example) No new dependencies without a cell that owns the manifest file.
`;

/** The files init_blueprint installs, for the engine repository and tag given (defaults: KIT_ENGINE_REPO, KIT_ENGINE_TAG). */
export function kitFiles(params: KitParams = {}): Record<string, string> {
  const repo = params.engineRepo ?? KIT_ENGINE_REPO;
  const tag = params.engineTag ?? KIT_ENGINE_TAG;
  if (!REPO_RE.test(repo)) throw new Error(`invalid engineRepo ${JSON.stringify(repo)}: expected owner/name`);
  if (!TAG_RE.test(tag)) throw new Error(`invalid engineTag ${JSON.stringify(tag)}: expected a git tag name`);
  const wf = (t: string) => render(t, repo, tag);
  const md = (t: string) => t.replaceAll("§", () => "`");
  return {
    ".github/workflows/cell-checks.yml": wf(CELL_CHECKS),
    ".github/workflows/cell-gate.yml": wf(CELL_GATE),
    ".github/workflows/cell-preflight.yml": wf(CELL_PREFLIGHT),
    ".github/workflows/validate-plan.yml": wf(VALIDATE_PLAN),
    "BLUEPRINT.md": md(BLUEPRINT_MD),
    "blueprint.yaml": BLUEPRINT_YAML,
    "cells/_TEMPLATE.yaml": CELL_TEMPLATE,
    "docs/decisions.md": md(DECISIONS_MD),
  };
}

export const KIT_FILES: Record<string, string> = kitFiles();
