// The Blueprint Kit that init_blueprint installs. Edited by hand: scripts/embed_kit.py regenerates the old Python kit, do not run it.
// The workflows check the engine out from a git tag (kit parameters KIT_ENGINE_REPO and KIT_ENGINE_TAG) and run
// `node gate/engine/gate.ts`; the plan and the config are read from the default branch. No Python tool is part of the kit.
export const KIT_VERSION = "7e2b9a40";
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
        description: PR title (must start with cell(C-NNN):)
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
            if gh pr merge "$PR_NUMBER" --repo "$GITHUB_REPOSITORY" --squash --delete-branch --match-head-commit "$HEAD_SHA"; then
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
# Why pull_request_target: with a plain `pull_request` trigger the workflow file is taken from the PR branch,
# so an agent could edit .github/workflows/* inside its own PR and run a weaker gate. pull_request_target
# always uses the workflow definition from the BASE branch. The agent's code is only ever checked out as data
# and executed in the `accept` jobs of cell-checks.yml, which have a read-only token and no secrets.
#
# Edit `branches` if your default branch is not main.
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
    if: startsWith(github.head_ref, 'cell/') && github.event.pull_request.head.repo.full_name == github.repository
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

