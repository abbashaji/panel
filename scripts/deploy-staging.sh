#!/usr/bin/env bash
# Deploy the STAGING Worker from the current checkout (staging may deploy from main;
# production deploys only from tags, via scripts/release.sh).
# Usage: bash scripts/deploy-staging.sh
set -euo pipefail

cd "$(dirname "$0")/.."

PROD_NAME="blueprint-mcp"
CONFIG="deploy/staging/wrangler.staging.jsonc"

die() {
  echo "deploy-staging: $1" >&2
  exit 1
}

[ -f "$CONFIG" ] || die "missing $CONFIG"

# Read the Worker name from the config (full-line // comments are stripped first).
name="$(sed -E 's#^[[:space:]]*//.*$##' "$CONFIG" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{process.stdout.write(String(JSON.parse(s).name||""))})')" || die "could not read the name from $CONFIG"

[ -n "$name" ] || die "no Worker name in $CONFIG"
[ "$name" != "$PROD_NAME" ] || die "refusing to run: the configured name is the production name ($PROD_NAME)"

if grep -q 'REPLACE_WITH_STAGING_KV_ID' "$CONFIG"; then
  die "the KV namespace id is still the placeholder; follow deploy/staging/OWNER-STEPS.md first"
fi

[ -d web/dist ] || die "web/dist is missing; build the panel first: npm --prefix web ci && npm --prefix web run build"

echo "==> wrangler deploy ($name)"
npx wrangler deploy --config "$CONFIG"
