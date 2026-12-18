# IB Gateway setup

The app is moving from the Client Portal gateway to IB Gateway and the TWS API (ADR 0005). These steps are yours to do. Nothing here costs money or needs a new username.

Menu names are as IBKR shows them in IB Gateway 10.x and may differ slightly in your version.

## 1. Install the official TWS API

The app's Java service uses IBKR's official Java client. It is read from the installed folder and never copied into the repo.

1. Download the TWS API for macOS from https://interactivebrokers.github.io/ and run its installer. Done on 2026-11-29: version 1050.02, installed in `~/Applications/TWS API 1050.02`.
2. The service's build finds `source/javaclient/TwsApi.jar` and `source/javaclient/jars/protobuf-java-*.jar` there. After an upgrade, update the path in `backend/local.properties` (not committed).

## 2. Install IB Gateway

1. Download **IB Gateway (Latest)** for macOS from IBKR's site (search for "IB Gateway download" on interactivebrokers.com).
2. Install it as a normal Mac app.
3. Start it, choose **IB API** and **Paper Trading**, and log in with the Paper Account. Approve 2FA if asked. (Live Trading comes only after every feature is built and tested; see ADR 0002.)
   - When you switch to live later: choose **Live Trading** and log in with your usual LYNX username and password. Approve 2FA in the phone app.
   - This logs out the Client Portal gateway, because IBKR allows one session per username. Until the move is finished, use one or the other.
   - If IBKR's IB Gateway does not accept the LYNX login, check LYNX's download page for its own build and tell Claude.

## 3. API settings

In IB Gateway, open **Configure → Settings → API → Settings** and set:

| Setting | Value | Why |
|---|---|---|
| Enable ActiveX and Socket Clients | On | The app connects through the socket. |
| Socket port | 4002 | IB Gateway's default for paper accounts, and the backend's default. Live is 4001: start the backend with `IB_PORT=4001` once you switch. |
| **Read-Only API** | **On** | No orders can go through the API until stage 2. You switch this off yourself when orders are built. |
| Allow connections from localhost only | On | Only this Mac can connect. |
| Trusted IPs | 127.0.0.1 only | Same reason. |
| Master API client ID | Empty | Not needed. |

Click **OK**. IB Gateway keeps these settings.

## 4. Daily use

- Log in to IB Gateway once a day with 2FA, like the Client Portal login today.
- IB Gateway restarts itself once a day. Keep the auto-restart time outside the hours you use the app (**Configure → Settings → Lock and Exit**).
- When the move is finished, `scripts/start.sh` opens IB Gateway, starts the Java service and the app, and waits until port 4002 answers.
