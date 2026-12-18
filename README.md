# Trading

A personal, local-only trading app for one LYNX (Interactive Brokers) Account. Stage 1 is a read-only Portfolio view. Domain terms are in [GLOSSARY.md](GLOSSARY.md); decisions are in [docs/adr](docs/adr).

## Run it

The IBKR Client Portal Gateway is not committed. See ADR 0001 for how it is set up. Once it is in `gateway/`, run:

```bash
scripts/start.sh
```

This starts the gateway and the app, unless either is already running, and opens https://localhost:5055. A gateway that is running but logged out is restarted first: after a network drop it keeps a stale login and 2FA approvals never reach it. So if 2FA hangs, run the script again. Log in there with your LYNX account and approve 2FA in the phone app. The script then opens http://localhost:3000 by itself. The session lasts at most a day. Ctrl-C stops whatever the script started. The gateway's output goes to `gateway/logs/gateway.out`.

To do the same by hand:

1. Start the IBKR Client Portal Gateway, which is not committed. See ADR 0001 for how it is set up.

   ```bash
   cd gateway && bin/run.sh root/conf.yaml
   ```

2. Log in at https://localhost:5055 with your LYNX account and approve 2FA in the phone app. The session lasts at most a day.
3. Start the app, then open http://localhost:3000.

   ```bash
   npm run dev
   ```

Optional: for realized P&L and dividends this year, set up an IBKR Flex Query and token as described in [docs/flex-setup.md](docs/flex-setup.md).

The app listens only on 127.0.0.1. Only its server talks to the gateway; the browser never does. To use a different gateway address, set `IBKR_GATEWAY_URL`. It must point at this machine.

## Backend (moving to IB Gateway)

The app is moving from the Client Portal gateway to IB Gateway and the TWS API (ADR 0005). A Java service in `backend/` holds the connection to IB Gateway, using IBKR's official Java client, and offers it to the app over a WebSocket on `127.0.0.1:4100`. `scripts/start.sh` builds and starts it. It needs Java 25 and `backend/local.properties` pointing at your TWS API install (see `backend/local.properties.example` and [docs/ib-gateway-setup.md](docs/ib-gateway-setup.md)). The line under the Account status shows whether the backend and IB Gateway are connected. The Research Checklist's News and Analyst Views steps already come from it: if the backend is not running, those two steps say so and the rest of the checklist still works.

To run it by hand:

```bash
cd backend && ./gradlew installDist && build/install/trading-backend/bin/trading-backend
```

The Account status line, the Overview totals and Allocation, the Positions, Ideas and Rebalance tabs and the Performance chart's benchmarks load from IB Gateway through the backend. Performance no longer uses PortfolioAnalyst: its returns come from the Flex history. Without a market data subscription IBKR sends delayed data, so Option Greeks can be about 15 minutes old; the Positions tab says so.

Backend tests: `cd backend && ./gradlew test`.

What has moved so far:

- **Ideas tab:** symbol search, prices, daily bars, the Research Checklist's market data and the Screener come from IB Gateway through the backend. So do the held quantity, "start from a Position" and the exchange rates for sizing. The next-earnings date is shown as "Not available": IB Gateway has no free source for it (ADR 0005).
- **Rebalance tab:** Positions, cash and whether a holding is an ETF or a Stock come from IB Gateway. Right after the backend starts, IBKR may not have said yet whether a holding is an ETF; until then it counts as a Stock.
- **Performance tab:** the Time-weighted and Money-weighted Return are worked out from the Flex history (each day's Net Liquidation Value and deposits), plus today's Net Liquidation Value from IB Gateway. The Flex history is always the live Account's. Today's value is only added when IB Gateway is logged in to that same Account; on the Paper Account the tab says so and the returns end at the last Flex day.
- **Allocation** (Overview tab) is IB Gateway's Account by Instrument Type, sector and currency. Sector is IBKR's industry per contract; Options and CFDs take their Underlying's, and ETFs, which IBKR gives none, are one "ETFs" slice. Region and country are gone (ADR 0005).
- **Account status:** the line above the tabs names the Account IB Gateway is logged in to. On the paper login that is the Paper Account, not the live one.
- **Prices on IB Gateway** are real-time where the account has a market data subscription, and otherwise delayed (about 15 minutes) or, with the market shut, the last close. The checklist and Screener say which. Without a real-time subscription, IBKR also warns that the scanner's ranking is not exact; the Screener says so. The app buys no data (ADR 0004).
- **Pacing:** the backend keeps IBKR's limits (one search and one scan a second, history one at a time and at most 60 per ten minutes, 40 messages a second), so a busy moment makes a request wait rather than fail.

## Data

Trade Ideas (the Ideas tab) are saved as JSON files in `~/Library/Application Support/Trading App/trade-ideas/`, outside the repo, so they survive a fresh clone and are included in Time Machine backups. Set `TRADING_DATA_DIR` to use another folder. See ADR 0003.

## Test

```bash
npm test
```
