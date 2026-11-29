#!/bin/bash
# Start the IBKR Client Portal Gateway, the Java backend and the app, then open the
# gateway login page. (The backend talks to IB Gateway, which you start yourself until
# the move in ADR 0005 is finished.)
# A running app is reused, and so is a running gateway that is logged in. A running
# gateway that is logged out is restarted first (see "Stale gateway" below).
# Ctrl-C stops what this script started.

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
GATEWAY_PORT=5055
APP_PORT=3000
BACKEND_PORT=4100
LOGIN_URL="https://localhost:${GATEWAY_PORT}"
APP_URL="http://localhost:${APP_PORT}"
LOG_DIR="$ROOT/gateway/logs"

pids=()
cleanup() {
  if [ ${#pids[@]} -gt 0 ]; then
    echo
    echo "Stopping: ${pids[*]}"
    kill "${pids[@]}" 2>/dev/null || true
    wait 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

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

logged_in() {
  # IBKR's edge rejects requests without a User-Agent, and bodiless POSTs without a length.
  curl -sk -A trading-app -d '' --max-time 5 "$LOGIN_URL/v1/api/iserver/auth/status" 2>/dev/null \
    | grep -q '"authenticated":true'
}

start_gateway() {
  [ -x "$ROOT/gateway/bin/run.sh" ] || { echo "No gateway at $ROOT/gateway. See docs/adr/0001." >&2; exit 1; }
  command -v java >/dev/null || { echo "Java not found; the gateway needs it." >&2; exit 1; }
  echo "Starting gateway (log: gateway/logs/gateway.out)..."
  (cd "$ROOT/gateway" && exec bin/run.sh root/conf.yaml) >"$LOG_DIR/gateway.out" 2>&1 &
  pids+=($!)
  wait_for_port "$GATEWAY_PORT" "Gateway"
}

# Stale gateway: when the network drops (Wi-Fi change, sleep), IBKR ends the session
# but the gateway process keeps its old login state. A new login through that process
# hangs at 2FA: the phone approval never reaches it. A fresh process logs in fine,
# so a logged-out gateway is always restarted before the login page opens.
stop_gateway() {
  local pid
  pid=$(lsof -nP -t -iTCP:"$GATEWAY_PORT" -sTCP:LISTEN 2>/dev/null || true)
  [ -n "$pid" ] || return 0
  if ! ps -o command= -p "$pid" | grep -q 'clientportal.gw.GatewayStart'; then
    echo "Port $GATEWAY_PORT is used by something other than the gateway (pid $pid); not stopping it." >&2
    exit 1
  fi
  echo "Gateway is running but logged out; restarting it so 2FA starts from a clean state..."
  kill "$pid"
  for _ in $(seq 1 20); do
    listening "$GATEWAY_PORT" || return 0
    sleep 0.5
  done
  echo "Gateway (pid $pid) did not stop within 10s." >&2
  exit 1
}

# 1. Gateway
if listening "$GATEWAY_PORT" && logged_in; then
  echo "Gateway already running and logged in."
else
  listening "$GATEWAY_PORT" && stop_gateway
  start_gateway
fi

# 2. Backend (ADR 0005): builds itself when needed, then listens on 127.0.0.1:4100
if listening "$BACKEND_PORT"; then
  echo "Backend already running on port $BACKEND_PORT."
else
  [ -f "$ROOT/backend/local.properties" ] || { echo "Missing backend/local.properties. See backend/local.properties.example." >&2; exit 1; }
  echo "Building backend..."
  (cd "$ROOT/backend" && ./gradlew -q installDist)
  echo "Starting backend (log: backend/build/backend.out)..."
  (cd "$ROOT/backend" && exec build/install/trading-backend/bin/trading-backend) >"$ROOT/backend/build/backend.out" 2>&1 &
  pids+=($!)
  wait_for_port "$BACKEND_PORT" "Backend"
fi

# 3. App
if listening "$APP_PORT"; then
  echo "App already running on port $APP_PORT."
else
  echo "Starting app..."
  (cd "$ROOT" && exec npm run dev) &
  pids+=($!)
  wait_for_port "$APP_PORT" "App"
fi

# 4. Login page, then the app once the gateway session is authenticated
if logged_in; then
  echo "Already logged in."
else
  echo "Opening $LOGIN_URL — log in and approve 2FA."
  open "$LOGIN_URL"
  echo "Waiting for login (up to 10 minutes)..."
  for _ in $(seq 1 300); do
    logged_in && break
    sleep 2
  done
  logged_in || { echo "Not logged in after 10 minutes; open $APP_URL yourself once you are." >&2; }
fi

if logged_in; then
  echo "Logged in. Opening $APP_URL"
  open "$APP_URL"
fi

if [ ${#pids[@]} -eq 0 ]; then
  echo "Nothing new was started; exiting."
  trap - EXIT
  exit 0
fi

echo "Press Ctrl-C to stop."
wait
