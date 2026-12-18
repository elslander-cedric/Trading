# Trading

A personal, local-only trading app for one LYNX (Interactive Brokers) Account. Stage 1 is a read-only Portfolio view. Domain terms are in [GLOSSARY.md](GLOSSARY.md); decisions are in [docs/adr](docs/adr).

## Run it

The app reads the Account through IB Gateway, IBKR's login app on this Mac, and a Java service in `backend/` that holds the connection (ADR 0005). Set up IB Gateway and the TWS API once, as described in [docs/ib-gateway-setup.md](docs/ib-gateway-setup.md). The backend needs Java 25 and `backend/local.properties` pointing at your TWS API install (see `backend/local.properties.example`). Then run:

```bash
scripts/start.sh                # IB Gateway on the live Account (port 4001)
IB_PORT=4002 scripts/start.sh   # IB Gateway on the Paper Account (port 4002)
```

The script checks that IB Gateway is listening on `IB_PORT`. If it is not, it opens the IB Gateway app: log in there with your LYNX account (IB API, Live or Paper Trading) and approve 2FA in the phone app. It then builds and starts the backend and the app, unless either is already running, and opens http://localhost:3000 once IB Gateway answers. The login lasts at most a day. Ctrl-C stops whatever the script started. The backend's output goes to `backend/build/backend.out`. `APP_PORT` and `BACKEND_PORT` move the app and the backend off 3000 and 4100.

To do the same by hand:

1. Start IB Gateway and log in.
2. Start the backend. It listens on `127.0.0.1:4100` and connects to IB Gateway by itself, retrying every few seconds while IB Gateway is down or logged out.

   ```bash
   cd backend && ./gradlew installDist && IB_PORT=4001 build/install/trading-backend/bin/trading-backend
   ```

3. Start the app, then open http://localhost:3000.

   ```bash
   npm run dev
   ```

Optional: for realized P&L, dividends and Performance, set up an IBKR Flex Query and token as described in [docs/flex-setup.md](docs/flex-setup.md).

The app and the backend listen only on 127.0.0.1. Only the app's server talks to the backend, and only the backend talks to IB Gateway; the browser never does. The line under the Account status shows whether the backend and IB Gateway are connected. If the backend is not running, the Research Checklist's News and Analyst Views steps say so and the rest of the checklist still works.

Backend tests: `cd backend && ./gradlew test`.

## IB Gateway (ADR 0005)

The app used to read IBKR through the Client Portal gateway (ADR 0001). That has been removed: everything now comes from IB Gateway through the backend, apart from the Flex history, which the app reads from IBKR's Flex Web Service.

What changed in the move:

- **Ideas tab:** symbol search, prices, daily bars, the Research Checklist's market data and the Screener come from IB Gateway through the backend. So do the held quantity, "start from a Position" and the exchange rates for sizing. The next-earnings date is shown as "Not available": IB Gateway has no free source for it (ADR 0005).
- **Rebalance tab:** Positions, cash and whether a holding is an ETF or a Stock come from IB Gateway. Right after the backend starts, IBKR may not have said yet whether a holding is an ETF; until then it counts as a Stock.
- **Performance tab:** the Time-weighted and Money-weighted Return are worked out from the Flex history (each day's Net Liquidation Value and deposits), plus today's Net Liquidation Value from IB Gateway. The Flex history is always the live Account's. Today's value is only added when IB Gateway is logged in to that same Account; on the Paper Account the tab says so and the returns end at the last Flex day.
- **Allocation** (Overview tab) is IB Gateway's Account by Instrument Type, sector and currency. Sector is IBKR's industry per contract; Options and CFDs take their Underlying's, and ETFs, which IBKR gives none, are one "ETFs" slice. Region and country are gone (ADR 0005).
- **Account status:** the line above the tabs names the Account IB Gateway is logged in to. On the paper login that is the Paper Account, not the live one.
- **Prices on IB Gateway** are real-time where the account has a market data subscription, and otherwise delayed (about 15 minutes) or, with the market shut, the last close. The checklist and Screener say which. Without a real-time subscription, IBKR also warns that the scanner's ranking is not exact; the Screener says so. The app buys no data (ADR 0004).
- **Pacing:** the backend keeps IBKR's limits (one search and one scan a second, history one at a time and at most 60 per ten minutes, 40 messages a second), so a busy moment makes a request wait rather than fail.

## Options tab: Option Chain and Combo builder

Pick an Underlying by search, or with "Chain" on a Stock or ETF row of the Positions tab, then choose an expiry. The chain shows the 24 strikes around the Underlying's price (or every 2.5, 5, 10 or 25 for wider Combos) with bid, ask, last, implied volatility and delta, and says whether the prices are real-time, delayed or frozen. B and S add a call or put as a bought or sold Leg. The Combo builder shows the net debit or credit at mid, Max Loss, max gain and Breakevens at expiry, and refuses any Combo that is not Defined Risk (ADR 0006). An allowed Combo becomes a Combo Draft (`src/lib/orders/combo.ts`) for the order ticket. Nothing on this tab sends an order: the figures are for display, and the order engine works Max Loss out again.

Why a tab of its own: the chain and the builder need the full width and stay open while you compare expiries, and Combos are not Trade Ideas (those are Stocks and ETFs only). Positions links to it.

Behind it, the backend asks IBKR for the Underlying's option parameters (reqSecDefOptParams), then the contract details of each shown strike (one request per strike; the whole expiry at once takes IBKR over ten seconds for SPY), then free, non-regulatory snapshots with IBKR's option computations. At most 40 snapshots are open at once, so a chain never uses up the account's market data lines. An option snapshot ends about a second after its bid and ask arrive (three when the Greeks are late) rather than after IBKR's 11 seconds: a 48-Option SPY chain loads in about 4 seconds.

## Data

Trade Ideas (the Ideas tab) are saved as JSON files in `~/Library/Application Support/Trading App/trade-ideas/`, outside the repo, so they survive a fresh clone and are included in Time Machine backups. Set `TRADING_DATA_DIR` to use another folder. See ADR 0003.

## Test

```bash
npm test
```
