#!/usr/bin/env bash
# Read-only check after a deploy: the Worker answers, login works, and it reports the commit just deployed.
# Env: WORKER_URL, PANEL_PASSWORD. Usage: smoke.sh <commit sha>
set -euo pipefail
expected="$1"
: "${WORKER_URL:?set the WORKER_URL variable on this environment}"
: "${PANEL_PASSWORD:?set the PANEL_PASSWORD secret on this environment}"
base="${WORKER_URL%/}"
jar="$(mktemp)"
trap 'rm -f "$jar"' EXIT

last="no attempt"
for attempt in $(seq 1 "${SMOKE_ATTEMPTS:-12}"); do
  anon="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "$base/panel/api/build" || true)"
  if [ "$anon" != "401" ]; then
    last="without login expected 401, got $anon"
  elif ! node -e 'process.stdout.write(JSON.stringify({password: process.env.PANEL_PASSWORD}))' |
    curl -sf -o /dev/null --max-time 15 -c "$jar" -H 'content-type: application/json' --data-binary @- "$base/panel/api/login"; then
    last="login failed"
  else
    got="$(curl -sf --max-time 15 -b "$jar" "$base/panel/api/build" |
      node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{process.stdout.write(String(JSON.parse(s).commit))}catch{}})' || true)"
    if [ "$got" = "$expected" ]; then
      echo "smoke: OK, $base runs $expected"
      exit 0
    fi
    last="expected commit $expected, got ${got:-nothing}"
  fi
  echo "smoke: attempt $attempt: $last"
  sleep "${SMOKE_WAIT:-5}"
done
echo "smoke: FAILED: $last" >&2
exit 1
