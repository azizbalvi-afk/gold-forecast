#!/usr/bin/env bash
# Publishes the weekly-reports app data to reports/data.json.
# Usage: bash reports/tools/publish.sh <series-list> <reports-list> [lock-file]
#   Without a lock file (or with a missing/empty one) the data is plain JSON.
#   With the lock from the page "قفل تقاريري" it is encrypted.
set -euo pipefail
cd "$(dirname "$0")/../.."
LOCK="${3:--}"; [ -s "$LOCK" ] || LOCK="-"
git pull --rebase --autostash -q origin main
node reports/tools/build.mjs "$1" "$2" "$LOCK" reports/data.json
git add -f reports/data.json
if git diff --cached --quiet; then echo "nothing to publish"; exit 0; fi
git commit -q -m "Update weekly reports" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
for i in 1 2 3 4; do
  if git -c push.negotiate=true push -q origin main; then echo "published $(git rev-parse --short HEAD)"; exit 0; fi
  sleep $((i * 2)); git pull --rebase -q origin main
done
echo "push failed" >&2; exit 1
