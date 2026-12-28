#!/bin/sh
# Installs the packaged extension as a user would, then runs suite.cjs inside VS Code. The project is mounted read-only.
set -e
W=$(mktemp -d)
mkdir -p "$W/files/Größe, 100%" "$W/tests"
cp /work/tools/vscode-test/suite.cjs "$W/tests/"
printf '{"name":"cal-tests","publisher":"test","version":"0.0.1","engines":{"vscode":"^1.100.0"}}' > "$W/tests/package.json"
F() { cp "/work/conformance/$1/input.txt" "$W/files/$2"; }
F FMT/FMT-003-code-page-850 cp850.cal
F FMT/FMT-003-code-page-1252 "Größe, 100%/cp1252.TXT"
F FMT/FMT-034-actions-then-property page.txt
F STM/STM-002-semicolon-before-else else.cal
F RES/RES-024-same-word-is-no-use names.cal
echo 'Dear OBJECT Table 18, this is a letter' > "$W/files/letter.txt"
/vscode/bin/code --no-sandbox --user-data-dir "$W/user" --extensions-dir "$W/ext" --install-extension /work/dist/cal-language.vsix
xvfb-run -a /vscode/code --no-sandbox --disable-gpu --disable-workspace-trust --skip-welcome --skip-release-notes --user-data-dir "$W/user" --extensions-dir "$W/ext" \
  --extensionDevelopmentPath="$W/tests" --extensionTestsPath="$W/tests/suite.cjs" "$W/files" > "$W/log" 2>&1 && code=0 || code=$?
grep -E '^(ok|FAIL|   [|])' "$W/log" || { tail -40 "$W/log"; exit 1; }
grep -q '^FAIL' "$W/log" && exit 1
exit $code
