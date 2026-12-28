#!/bin/bash
# Stop the app, the Java backend and IB Gateway. Each gets 10 seconds to close by itself
# and is killed after that. Starting IB Gateway again needs a new login with 2FA.
#
#   scripts/stop.sh                  stop all three
#   scripts/stop.sh --keep-gateway   leave IB Gateway logged in
#
# APP_PORT (3000) and BACKEND_PORT (4100) can be overridden, as in start.sh. Copies of the
# app on other ports keep running, but lose their IBKR connection when IB Gateway stops.
# Orders already at IBKR are not cancelled.

set -euo pipefail

APP_PORT="${APP_PORT:-3000}"
BACKEND_PORT="${BACKEND_PORT:-4100}"
GRACE_SECONDS=10

alive() { kill -0 "$1" 2>/dev/null; }

# stop_pids <name> <pid>...
stop_pids() {
  local name=$1 pid left
  shift
  echo "Stopping $name..."
  kill "$@" 2>/dev/null || true
  for _ in $(seq 1 $((GRACE_SECONDS * 5))); do
    left=""
    for pid in "$@"; do if alive "$pid"; then left="$left $pid"; fi; done
    if [ -z "$left" ]; then echo "$name stopped."; return 0; fi
    sleep 0.2
  done
  echo "$name did not close in ${GRACE_SECONDS}s; killing it."
  # shellcheck disable=SC2086
  kill -9 $left 2>/dev/null || true
}

# stop_port <name> <port> <pattern>: stops what listens on the port, if its command matches.
stop_port() {
  local name=$1 port=$2 pattern=$3 pid
  pid=$(lsof -tnP -iTCP:"$port" -sTCP:LISTEN 2>/dev/null | head -n 1) || true
  if [ -z "$pid" ]; then
    echo "$name is not running on port $port."
  elif ! ps -ww -o command= -p "$pid" | grep -Eq "$pattern"; then
    echo "Port $port is used by another program (process $pid); left alone." >&2
  else
    stop_pids "$name" "$pid"
  fi
}

gateway_pids() { pgrep -f '/IB Gateway[^/]*\.app/Contents/MacOS/' || true; }

stop_gateway() {
  local pids
  pids=$(gateway_pids)
  if [ -z "$pids" ]; then
    echo "IB Gateway is not running."
    return 0
  fi
  # shellcheck disable=SC2086
  stop_pids "IB Gateway" $pids
}

main() {
  local keep_gateway=""
  case "${1:-}" in
    "") ;;
    --keep-gateway) keep_gateway=1 ;;
    *) echo "Usage: scripts/stop.sh [--keep-gateway]" >&2; exit 2 ;;
  esac
  stop_port "App" "$APP_PORT" 'next-server|next dev|next start'
  stop_port "Backend" "$BACKEND_PORT" 'trading-backend'
  if [ -n "$keep_gateway" ]; then echo "IB Gateway left as it is."; else stop_gateway; fi
}

# Sourcing the script (for a test) defines the functions without stopping anything.
if [ "${BASH_SOURCE[0]}" = "$0" ]; then
  main "$@"
fi
