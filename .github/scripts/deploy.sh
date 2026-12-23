#!/usr/bin/env bash
# Runs in a deploy job, with the Cloudflare token. It lives under .github/ so cells cannot edit it.
# Usage: deploy.sh <wrangler config> <version label> <commit sha>
set -euo pipefail
config="$1" version="$2" commit="$3"

# A [build] section would run repository code with the token in the environment.
if grep -Eq '^[[:space:]]*(\[build\]|build[[:space:]]*=|"build"[[:space:]]*:)' "$config"; then
  echo "deploy: $config has a build section; refusing to run it with the token" >&2
  exit 1
fi
[ -d web/dist ] || { echo "deploy: web/dist is missing" >&2; exit 1; }

npx --no-install wrangler deploy --config "$config" \
  --var "BUILD_VERSION:$version" \
  --var "BUILD_COMMIT:$commit" \
  --var "BUILD_TIME:$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  --var "BUILD_REPO:$GITHUB_REPOSITORY"
