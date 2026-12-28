#!/bin/bash
# Start the Java backend and the app, and check that IB Gateway is logged in (ADR 0005).
# If IB Gateway is not listening on its API port, the script opens the IB Gateway app for
# you to log in (2FA), starts the backend and the app anyway, then opens the app once
# IB Gateway answers. The backend connects to IB Gateway by itself as soon as it can.
#
# It asks whether to use the Paper Account or the live Account. To skip the question, set
# IB_PORT, IB Gateway's API port: `IB_PORT=4002 scripts/start.sh` for paper, 4001 for live.
# Without a terminal to ask in, it uses live. The backend is started with the same port.
# APP_PORT (3000) and BACKEND_PORT (4100) can be overridden the same way.
#
# A running backend or app is reused. Ctrl-C stops what this script started;
# scripts/stop.sh stops everything, IB Gateway too.

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
IB_PORT="${IB_PORT:-}"
APP_PORT="${APP_PORT:-3000}"
BACKEND_PORT="${BACKEND_PORT:-4100}"
APP_URL="http://localhost:${APP_PORT}"
export BACKEND_PORT

pids=()
cleanup() {
  if [ ${#pids[@]} -gt 0 ]; then
    echo
    echo "Stopping: ${pids[*]}"
    kill "${pids[@]}" 2>/dev/null || true
    wait 2>/dev/null || true
  fi
}

listening() { lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1; }

wait_for_port() {
  local port=$1 name=$2
  for _ in $(seq 1 60); do
    listening "$port" && return 0
    sleep 1
  done
  echo "$name did not start on port $port within 60s." >&2
  exit 1
}

kind_of() { [ "$1" = 4001 ] && echo "Live Trading" || echo "Paper Trading"; }
account_kind() { kind_of "$IB_PORT"; }

# Sets IB_PORT: as given, else by asking. Enter alone picks nothing, so live is never an accident.
choose_account() {
  if [ -z "$IB_PORT" ] && [ ! -t 0 ]; then IB_PORT=4001; fi
  if [ -z "$IB_PORT" ]; then
    local paper="" live="" answer
    if listening 4002; then paper="  (IB Gateway is logged in to this one)"; fi
    if listening 4001; then live="  (IB Gateway is logged in to this one)"; fi
    echo "Which account do you want to use?"
    echo "  1) Paper account$paper"
    echo "  2) Real (live) account$live"
    while [ -z "$IB_PORT" ]; do
      read -r -p "Type 1 or 2: " answer || { echo; echo "No account chosen." >&2; exit 1; }
      case "$answer" in
        1) IB_PORT=4002 ;;
        2) IB_PORT=4001 ;;
      esac
    done
  fi
  export IB_PORT
  echo "Using $(account_kind), IB Gateway port $IB_PORT."
}

# A running backend is reused, but only when it is for the chosen account.
check_running_backend() {
  local pid port
  pid=$(lsof -tnP -iTCP:"$BACKEND_PORT" -sTCP:LISTEN 2>/dev/null | head -n 1) || true
  [ -n "$pid" ] || return 0
  port=$(ps eww -o command= -p "$pid" | tr ' ' '\n' | sed -n 's/^IB_PORT=//p' | head -n 1) || true
  port="${port:-4001}" # the backend's own default
  if [ "$port" != "$IB_PORT" ]; then
    echo "A backend is already running for $(kind_of "$port"). Run scripts/stop.sh first, then start again." >&2
    exit 1
  fi
}

# The newest IB Gateway app, whatever its version: IBKR installs it in a folder named
# after the version, e.g. ~/Applications/IB Gateway 10.54/IB Gateway 10.54.app.
ib_gateway_app() {
  local apps=()
  shopt -s nullglob
  apps=("$HOME"/Applications/IB\ Gateway*/IB\ Gateway*.app /Applications/IB\ Gateway*/IB\ Gateway*.app)
  shopt -u nullglob
  [ ${#apps[@]} -gt 0 ] || return 1
  printf '%s\n' "${apps[@]}" | grep -v Uninstaller | sort -V | tail -n 1
}

# IB Gateway opens its API port only once someone is logged in.
check_ib_gateway() {
  if listening "$IB_PORT"; then
    echo "IB Gateway is listening on port $IB_PORT."
    return 0
  fi
  local app other=4001
  if [ "$IB_PORT" = 4001 ]; then other=4002; fi
  if listening "$other"; then
    echo "IB Gateway is logged in to $(kind_of "$other"), not $(account_kind)."
    echo "Log out there first, or run scripts/stop.sh and start again."
  fi
  if app=$(ib_gateway_app); then
    echo "IB Gateway is not listening on port $IB_PORT. Opening $(basename "$app")..."
    open "$app"
  else
    echo "IB Gateway is not listening on port $IB_PORT, and no IB Gateway app was found. Start it yourself." >&2
  fi
  echo "Log in there: choose IB API and $(account_kind), and approve 2FA in the phone app."
}

start_backend() {
  if listening "$BACKEND_PORT"; then
    echo "Backend already running on port $BACKEND_PORT."
    return 0
  fi
  [ -f "$ROOT/backend/local.properties" ] || { echo "Missing backend/local.properties. See backend/local.properties.example." >&2; exit 1; }
  echo "Building backend..."
  (cd "$ROOT/backend" && ./gradlew -q installDist)
  echo "Starting backend on port $BACKEND_PORT for IB Gateway on $IB_PORT (log: backend/build/backend.out)..."
  (cd "$ROOT/backend" && exec build/install/trading-backend/bin/trading-backend) >"$ROOT/backend/build/backend.out" 2>&1 &
  pids+=($!)
  wait_for_port "$BACKEND_PORT" "Backend"
}

start_app() {
  if listening "$APP_PORT"; then
    echo "App already running on port $APP_PORT."
    return 0
  fi
  echo "Starting app..."
  (cd "$ROOT" && BACKEND_URL="ws://127.0.0.1:${BACKEND_PORT}/ws" exec npx next dev -H 127.0.0.1 -p "$APP_PORT") &
  pids+=($!)
  wait_for_port "$APP_PORT" "App"
}

# Open the app once IB Gateway is logged in, waiting up to 10 minutes for the login.
open_app_when_logged_in() {
  if ! listening "$IB_PORT"; then
    echo "Waiting for the IB Gateway login (up to 10 minutes)..."
    for _ in $(seq 1 300); do
      listening "$IB_PORT" && break
      sleep 2
    done
  fi
  if listening "$IB_PORT"; then
    echo "Opening $APP_URL"
    open "$APP_URL"
  else
    echo "IB Gateway is still not listening on port $IB_PORT; open $APP_URL yourself once you are logged in." >&2
  fi
}

main() {
  choose_account
  check_running_backend
  trap cleanup EXIT INT TERM
  check_ib_gateway
  start_backend
  start_app
  open_app_when_logged_in

  if [ ${#pids[@]} -eq 0 ]; then
    echo "Nothing new was started; exiting."
    trap - EXIT
    exit 0
  fi

  echo "Press Ctrl-C to stop."
  wait
}

# Sourcing the script (for a test) defines the functions without starting anything.
if [ "${BASH_SOURCE[0]}" = "$0" ]; then
  main "$@"
fi
