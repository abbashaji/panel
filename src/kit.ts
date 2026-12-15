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

