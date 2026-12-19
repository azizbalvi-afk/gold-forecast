#!/usr/bin/env bash
# Publishes the site data written by the hourly analysis.
# Usage: bash tools/publish.sh [lock-file]
#   lock-file: the db_get output of config/lock from the Claude app. When it is
#   given, only the encrypted copy (data.enc.json) is committed and the plain
#   data.json is removed from the repository. Without it, data.json is
#   committed as before.
set -euo pipefail
cd "$(dirname "$0")/.."
LOCK="${1:-}"
git pull --rebase --autostash -q origin main
if [ -n "$LOCK" ] && [ -s "$LOCK" ]; then
  node tools/encrypt.mjs "$LOCK" data.json data.enc.json
  git rm --cached -q --ignore-unmatch data.json
  git add data.enc.json
else
  git rm --cached -q --ignore-unmatch data.enc.json
  rm -f data.enc.json
  git add -f data.json
fi
if [ -f candles.json ]; then git add candles.json
fi
if git diff --cached --quiet; then echo "nothing to publish"; exit 0; fi
git commit -q -m "Update gold analysis" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01RmtL8joEM3b7YXtBvDaC2r"
for i in 1 2 3 4; do
  if git -c push.negotiate=true push -q origin main; then echo "published $(git rev-parse --short HEAD)"; exit 0; fi
  sleep $((i * 2)); git pull --rebase -q origin main
done
echo "push failed" >&2; exit 1
