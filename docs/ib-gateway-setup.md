# IB Gateway setup

The app reads IBKR through IB Gateway and the TWS API (ADR 0005). These steps are yours to do. Nothing here costs money or needs a new username.

Menu names are as IBKR shows them in IB Gateway 10.x and may differ slightly in your version.

## 1. Install the official TWS API

The app's Java service uses IBKR's official Java client. It is read from the installed folder and never copied into the repo.

1. Download the TWS API for macOS from https://interactivebrokers.github.io/ and run its installer. Done on 2026-11-29: version 1050.02, installed in `~/Applications/TWS API 1050.02`.
2. The service's build finds `source/javaclient/TwsApi.jar` and `source/javaclient/jars/protobuf-java-*.jar` there. After an upgrade, update the path in `backend/local.properties` (not committed).

## 2. Install IB Gateway

1. Download **IB Gateway (Latest)** for macOS from IBKR's site (search for "IB Gateway download" on interactivebrokers.com).
2. Install it as a normal Mac app.
3. Start it, choose **IB API** and **Live Trading**, and log in with your usual LYNX username and password. Approve 2FA in the phone app. (See ADR 0002: live, read-only until stage 2.)
   - To test on the Paper Account instead: choose **Paper Trading**, log in with the Paper Account, and pick the paper account when `scripts/start.sh` asks.
   - IBKR allows one session per username, so logging in here logs out any other IBKR login with the same username, such as TWS or the mobile app's trading session.
   - If IBKR's IB Gateway does not accept the LYNX login, check LYNX's download page for its own build and tell Claude.

## 3. API settings

In IB Gateway, open **Configure → Settings → API → Settings** and set:

| Setting | Value | Why |
|---|---|---|
| Enable ActiveX and Socket Clients | On | The app connects through the socket. |
| Socket port | 4001 | IB Gateway's default for live accounts, and the backend's default. Paper is 4002: start with `IB_PORT=4002` for paper. |
| **Read-Only API** | **On** | No orders can go through the API until stage 2. You switch this off yourself when orders are built. |
| Allow connections from localhost only | On | Only this Mac can connect. |
| Trusted IPs | 127.0.0.1 only | Same reason. |
| Master API client ID | Empty | Not needed. |

Click **OK**. IB Gateway keeps these settings.

## 4. Daily use

- Log in to IB Gateway once a day with 2FA.
- IB Gateway restarts itself once a day. Keep the auto-restart time outside the hours you use the app (**Configure → Settings → Lock and Exit**).
- `scripts/start.sh` checks that IB Gateway is listening on its API port (4001 for live, 4002 for paper; it asks which account you want). If not, it opens the IB Gateway app for you to log in, starts the Java service and the app, and opens the app once the port answers. `scripts/stop.sh` stops all three, so the next start needs a new login; add `--keep-gateway` to stay logged in.
