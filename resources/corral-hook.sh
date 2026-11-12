#!/bin/sh
# corral-hook: forwards a Claude Code hook payload to corrald.
# Installed into ~/.claude*/settings.json as:  '<path>/corral-hook.sh' <account-id>
# Must never block or fail the agent: always exits 0, gives up after 1s.

SOCK="$HOME/Library/Application Support/Corral/corrald.sock"
[ -S "$SOCK" ] || exit 0

ACCOUNT="$1"
PAYLOAD=$(cat | tr -d '\n')
[ -n "$PAYLOAD" ] || PAYLOAD='{}'

# $PPID is normally the claude process, which lets corrald match the hook to a scanned PID.
printf '{"method":"hook.event","params":{"account":"%s","agentId":"%s","ppid":%s,"payload":%s}}\n' \
  "$ACCOUNT" "${CORRAL_AGENT_ID:-}" "${PPID:-0}" "$PAYLOAD" \
  | nc -U -w 1 "$SOCK" >/dev/null 2>&1

exit 0
