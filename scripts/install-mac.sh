#!/bin/bash
# Install this checkout for the logged-in macOS user. Tailscale Serve is separate.
set -eu
umask 077
test "$(uname -s)" = Darwin
cd "$(dirname "$0")/.."
root="$HOME/.local/share/chirality-dispatch"
test -s "$root/state/config.json"
node="$(node -p process.execPath)"
label=local.chirality.dispatch
plist="$HOME/Library/LaunchAgents/$label.plist"
domain="gui/$(id -u)"
if launchctl print "$domain/$label" >/dev/null 2>&1; then
  echo "Stop the existing service after confirming no assignments are running." >&2
  exit 1
fi
mkdir -p "$HOME/Library/LaunchAgents"
python3 - "$node" "$PWD" "$plist" "$root" "$label" <<'PY'
import sys,plistlib
node,app,plist,root,label=sys.argv[1:]
with open(plist,'wb') as f:
    plistlib.dump(dict(Label=label,ProgramArguments=[node, app+'/src/main.ts',root+'/state'],
        WorkingDirectory=app,RunAtLoad=True,KeepAlive=True,ThrottleInterval=10,
        StandardOutPath=root+'/service.log',StandardErrorPath=root+'/service.log',
        ProcessType='Background',ExitTimeOut=25),f)
PY
plutil -lint "$plist"
launchctl bootstrap "$domain" "$plist"
