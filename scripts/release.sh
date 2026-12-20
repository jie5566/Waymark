#!/usr/bin/env bash
# Release a new front-end version: ./scripts/release.sh 0.2.1 [--min 0.2.0]
#   - sets JV.APP_VERSION in app/js/version.js
#   - sets "version" (and optionally "minVersion") in app/version.json
#   - updates the ?v= cache-busting stamps in app/index.html so browsers never mix old and new files
# --min makes every copy older than that version show the blocking "please reload" screen.
set -euo pipefail
cd "$(dirname "$0")/.."
NEW="${1:?usage: scripts/release.sh <version> [--min <version>]}"
MIN=""
if [[ "${2:-}" == "--min" ]]; then MIN="${3:?--min needs a version}"; fi
[[ "$NEW" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "version must look like 1.2.3"; exit 1; }

sed -i.bak -E "s/JV\.APP_VERSION = \"[0-9.]+\"/JV.APP_VERSION = \"$NEW\"/" app/js/version.js
sed -i.bak -E "s/\"version\": \"[0-9.]+\"/\"version\": \"$NEW\"/" app/version.json
[[ -n "$MIN" ]] && sed -i.bak -E "s/\"minVersion\": \"[0-9.]+\"/\"minVersion\": \"$MIN\"/" app/version.json
sed -i.bak -E "s/\?v=[0-9.]+\"/?v=$NEW\"/g" app/index.html
rm -f app/js/version.js.bak app/version.json.bak app/index.html.bak

echo "Released $NEW${MIN:+ (minimum $MIN)}. Check with: git diff"
