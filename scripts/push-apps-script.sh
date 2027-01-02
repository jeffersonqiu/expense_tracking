#!/usr/bin/env bash
# Pushes apps-script/Code.gs to one Google account's Apps Script project with clasp.
# Usage: CLASPRC=<contents of ~/.clasprc.json> push-apps-script.sh <title> <create-if-missing: yes|no> [scriptId]
# Finds the project by exact title unless a scriptId is given. Never prints the token or ids.
set -euo pipefail
TITLE="$1"; CREATE="$2"; SCRIPT_ID="${3:-}"
CLASP="${CLASP:-npx --yes @google/clasp@3.4.1}"  # override only in tests
: "${CLASPRC:?CLASPRC is empty: add the secret to the apps-script environment}"

W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
umask 077
mkdir -p "$W/auth" "$W/src"
printf '%s' "$CLASPRC" > "$W/auth/.clasprc.json"
AUTH=(-A "$W/auth/.clasprc.json")

if [ -z "$SCRIPT_ID" ]; then
  $CLASP "${AUTH[@]}" list-scripts --json > "$W/list.json"
  SCRIPT_ID=$(node -e '
    const all = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    const hits = all.filter((s) => s.name === process.argv[2]);
    if (hits.length > 1) { console.error(`${hits.length} projects are named "${process.argv[2]}"; rename one or set its script id.`); process.exit(1); }
    console.log(hits[0]?.id ?? "");' "$W/list.json" "$TITLE")
fi

if [ -z "$SCRIPT_ID" ]; then
  if [ "$CREATE" != "yes" ]; then echo "::error::No Apps Script project named \"$TITLE\" in this account."; exit 1; fi
  mkdir -p "$W/new"
  (cd "$W/new" && $CLASP "${AUTH[@]}" create-script --type standalone --title "$TITLE" --rootDir "$W/new" --json > "$W/create.json")
  SCRIPT_ID=$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).scriptId)' "$W/create.json")
  echo "Created \"$TITLE\"."
fi

cp apps-script/Code.gs apps-script/appsscript.json "$W/src/"
node -e 'require("fs").writeFileSync(process.argv[1], JSON.stringify({ scriptId: process.argv[2], rootDir: process.argv[3] }))' "$W/src/.clasp.json" "$SCRIPT_ID" "$W/src"
(cd "$W/src" && $CLASP "${AUTH[@]}" -P "$W/src" push --force > "$W/push.log" 2>&1) || { sed -E 's/[A-Za-z0-9_-]{40,}/<id>/g' "$W/push.log"; exit 1; }
echo "Pushed Code.gs v$(sed -nE "s/^var SCRIPT_VERSION = '([^']+)'.*/\1/p" apps-script/Code.gs) to \"$TITLE\"."
