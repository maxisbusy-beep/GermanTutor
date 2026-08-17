#!/bin/sh
# Rebuild engine.js from index.html and run every test suite.
# Usage (from Git Bash, anywhere):  sh tests/run.sh
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
APP="$HERE/../index.html"
NODE="/c/Program Files/nodejs/node.exe"

# Pull the single <script> block out of the HTML, syntax-check it, then trim
# everything from the event-wiring section down (that half needs a real browser).
awk '/^<script>$/{f=1;next} /^<\/script>$/{f=0} f' "$APP" > "$HERE/check.js"
"$NODE" --check "$HERE/check.js"
awk '/SECTION: GLOBAL EVENT WIRING/{exit} {print}' "$HERE/check.js" | head -n -2 > "$HERE/engine.js"

rc=0
for suite in test_engine.js test_stage1.js test_stage3.js test_stage4.js test_stage5.js test_stage6.js; do
  [ -f "$HERE/$suite" ] || continue
  echo ""
  echo "################  $suite  ################"
  "$NODE" "$HERE/$suite" || rc=1
done
exit $rc
