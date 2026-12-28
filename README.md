# Trading

A personal, local-only trading app for one LYNX (Interactive Brokers) Account. Stage 1 is a read-only Portfolio view; stage 2 adds manual orders, on the Paper Account for now. Domain terms are in [GLOSSARY.md](GLOSSARY.md); decisions are in [docs/adr](docs/adr).

## Run it

The app reads the Account through IB Gateway, IBKR's login app on this Mac, and a Java service in `backend/` that holds the connection (ADR 0005). Set up IB Gateway and the TWS API once, as described in [docs/ib-gateway-setup.md](docs/ib-gateway-setup.md). The backend needs Java 25 and `backend/local.properties` pointing at your TWS API install (see `backend/local.properties.example`). Then run:

```bash
scripts/start.sh   # asks: Paper Account or real (live) Account
scripts/stop.sh    # stops the app, the backend and IB Gateway
```

To skip the question, set IB Gateway's port: `IB_PORT=4002 scripts/start.sh` for paper, `IB_PORT=4001` for live. `scripts/stop.sh --keep-gateway` leaves IB Gateway logged in, so the next start needs no 2FA. To switch between paper and live, run `scripts/stop.sh` and start again.

The start script checks that IB Gateway is listening on `IB_PORT`. If it is not, it opens the IB Gateway app: log in there with your LYNX account (IB API, Live or Paper Trading) and approve 2FA in the phone app. It then builds and starts the backend and the app, unless either is already running (a backend running for the other account is refused), and opens http://localhost:3000 once IB Gateway answers. The login lasts at most a day. Ctrl-C stops whatever the script started. The backend's output goes to `backend/build/backend.out`. `APP_PORT` and `BACKEND_PORT` move the app and the backend off 3000 and 4100.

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

Optional: for more headlines in the Research Checklist, add a free Finnhub key as described in [docs/finnhub-setup.md](docs/finnhub-setup.md).

Optional: for expected Results Dates of European Stocks, add a free Global Earnings API key as described in [docs/global-earnings-setup.md](docs/global-earnings-setup.md).

For Stocks listed in Brussels or Amsterdam, the News step also shows 90 days of official company announcements from the Belgian FSMA's STORI register and the Dutch AFM's register. These need no key. Of share buyback notices only the newest is shown, with a count of the rest.

The app and the backend listen only on 127.0.0.1. Only the app's server talks to the backend, and only the backend talks to IB Gateway; the browser never does. The line under the Account status shows whether the backend and IB Gateway are connected. If the backend is not running, the Research Checklist's News and Analyst Views steps say so and the rest of the checklist still works.

Backend tests: `cd backend && ./gradlew test`.

## IB Gateway (ADR 0005)

The app used to read IBKR through the Client Portal gateway (ADR 0001). That has been removed: everything now comes from IB Gateway through the backend, apart from the Flex history, which the app reads from IBKR's Flex Web Service.

What changed in the move:

- **Ideas tab:** symbol search, prices, daily bars, the Research Checklist's market data and the Screener come from IB Gateway through the backend. So do the held quantity, "start from a Position" and the exchange rates for sizing. The next Results Date doesn't: IB Gateway has no free source for it (ADR 0005), so it comes from you or Finnhub.
- **Upcoming results** (Overview tab) lists when the companies behind your Stock Positions, held Options and CFDs, and open Trade Ideas next publish results, soonest first. US dates are Finnhub's; dates for Brussels, Amsterdam, Paris and Xetra are Global Earnings API's, looked up about once a week. Both are only expected. A date you enter from the company's own calendar always goes first. "Add a Stock" follows any other Stock; those are kept in `followed-stocks/` in the data folder. Entered dates are kept in `results-dates/` in the data folder.
- **Results tab:** every US company's expected Results Date from Finnhub, by month or by week, up to 120 days ahead, larger companies first. In the month, your own US Stocks come first in bold, and clicking a day lists all its companies below the calendar, grouped by before open and after close. Search filters the days by ticker or name; "Find next date" jumps to a ticker's day. It needs the Finnhub key and has no European companies.
- **Rebalance tab:** Positions, cash and whether a holding is an ETF or a Stock come from IB Gateway. Right after the backend starts, IBKR may not have said yet whether a holding is an ETF; until then it counts as a Stock.
- **Performance tab:** the Time-weighted and Money-weighted Return are worked out from the Flex history (each day's Net Liquidation Value and deposits), plus today's Net Liquidation Value from IB Gateway. The Flex history is always the live Account's. Today's value is only added when IB Gateway is logged in to that same Account; on the Paper Account the tab says so and the returns end at the last Flex day.
- **Costs & charges** (Performance tab) sums what the Account paid from the same Flex history: commissions per Instrument Type and per currency, exchange and regulatory fees, transaction taxes such as the TOB, currency conversion commissions, market data and other fees, and interest paid. It shows them per month or year, as a share of traded value and of the average Net Liquidation Value, with a cumulative chart. Exchange and regulatory fees are split out only when the Flex query has the Commission Details section (docs/flex-setup.md, step 5); otherwise they stay inside commissions.
- **Allocation** (Overview tab) is IB Gateway's Account by Instrument Type, sector and currency. Sector is IBKR's industry per contract; Options and CFDs take their Underlying's, and ETFs, which IBKR gives none, are one "ETFs" slice. Region and country are gone (ADR 0005).
- **Account status:** the line above the tabs names the Account IB Gateway is logged in to. On the paper login that is the Paper Account, not the live one.
- **Prices on IB Gateway** are real-time where the account has a market data subscription, and otherwise delayed (about 15 minutes) or, with the market shut, the last close. The checklist and Screener say which. Without a real-time subscription, IBKR also warns that the scanner's ranking is not exact; the Screener says so. The app buys no data (ADR 0004).
- **Pacing:** the backend keeps IBKR's limits (one search and one scan a second, history one at a time and at most 60 per ten minutes, 40 messages a second), so a busy moment makes a request wait rather than fail.

## Options tab: Option Chain and Combo builder

Pick an Underlying by search, or with "Chain" on a Stock or ETF row of the Positions tab, then choose an expiry. The chain shows the 24 strikes around the Underlying's price (or every 2.5, 5, 10 or 25 for wider Combos) with bid, ask, last, implied volatility and delta, and says whether the prices are real-time, delayed or frozen. B and S add a call or put as a bought or sold Leg. The Combo builder shows the net debit or credit at mid, Max Loss, max gain and Breakevens at expiry, and refuses any Combo that is not Defined Risk (ADR 0006). An allowed Combo becomes a Combo Draft (`src/lib/orders/combo.ts`), and "Order ticket" opens the order ticket with it; one Leg makes a single Option order. The figures here are for display: the order engine works Max Loss out again.

Why a tab of its own: the chain and the builder need the full width and stay open while you compare expiries, and Combos are not Trade Ideas (those are Stocks and ETFs only). Positions links to it.

Behind it, the backend asks IBKR for the Underlying's option parameters (reqSecDefOptParams), then the contract details of each shown strike (one request per strike; the whole expiry at once takes IBKR over ten seconds for SPY), then free, non-regulatory snapshots with IBKR's option computations. At most 40 snapshots are open at once, so a chain never uses up the account's market data lines. An option snapshot ends about a second after its bid and ask arrive (three when the Greeks are late) rather than after IBKR's 11 seconds: a 48-Option SPY chain loads in about 4 seconds.

## Orders (stage 2, ADR 0007)

The backend can place limit orders, behind the hard guards of ADR 0002, all enforced in Java; the WebSocket protocol is in [docs/orders-protocol.md](docs/orders-protocol.md). The order screens on top of it (ADR 0008):

- **Mode indicator, top right, always visible:** Read-only or Trading Mode, with the Account. "Trading Mode…" asks once more, naming the Account and the limits; when the engine would refuse (not connected, live-account lock, no Order Value Limit) it says why instead. When the backend drops back to Read-only Mode, the indicator follows by itself.
- **Order ticket:** opened from "Order" on a Stock or ETF Position, a search on the Orders tab, "Order ticket" in the Combo builder, or a saved Trade Idea. Stocks and ETFs: buy, or sell from a Position (never more than held), at a limit, with the order value and its share of the Net Liquidation Value. Combos and single Options: a net limit per share that starts at the Legs' mid, as a debit or a credit. It warns when a limit is at or through the market (a buy at the ask, a debit above the mid), since that may fill at once.
- **Order Review:** always the step before submit. It shows the engine's order value, Max Loss, IBKR's margin change and commission, every refusal and IBKR warning, and a 60-second countdown; Submit works only on a fresh, passing review and in Trading Mode. After submit the dialog follows the order's status live and can cancel it while it works.
- **Orders tab:** every order working at IBKR, with Cancel for this app's own, and the latest 50 Order Journal entries with their events. It has its own tab because orders start in several places (Positions, Options, Ideas) and this is the one place that lists them all.
- **From a Trade Idea:** the ticket is filled in with the idea's side, quantity and entry, flags a live price more than `ideaEntryDriftPercent` (default 2) from the entry, and passes the idea's id, so the Order Journal links them. Once the order is placed the idea becomes Ordered.
- **Trades tab, Idea column:** a Closed Trade shows the Trade Idea it came from, matched through the Order Journal's Executions (IBKR's execution id, which Flex reports as ibExecID) or else the order's perm id (Flex's ibOrderID).

- **Paper Account only for now.** Orders, What-if Checks included, are refused unless IB Gateway is logged in to a Paper Account (`IB_PORT=4002`), or `allowLiveAccount=true` is set in `orders.properties`.
- **Read-only Mode** at every start and every IB Gateway reconnect. Trading Mode is an explicit switch and ends when the connection changes.
- **Review, then submit.** A review runs the guards and IBKR's What-if Check and returns a review id; submitting sends exactly that order, once, within 60 seconds.
- **Order Value Limit** in `~/Library/Application Support/Trading App/orders.properties` (not in the repo, not in the UI). Raising it means editing the file and restarting the backend. Without it every order is refused:

  ```properties
  orderValueLimit=5000
  orderValueLimitCurrency=EUR
  # Optional: a limit of its own for orders in one currency, used when IBKR has no rate for it
  orderValueLimit.USD=5500
  allowLiveAccount=false
  # The order ticket's own setting (the backend ignores it): flag a Trade Idea's order when the
  # live price is more than this many percent from the idea's entry. Default 2.
  ideaEntryDriftPercent=2
  ```

- **Limit orders only, Defined Risk only:** Stock and ETF sells only reduce a Position; Options and Combos follow ADR 0006.
- **Order Journal:** every review, submission, status change, Execution and cancel is written to `order-journal/` in the data folder.

IB Gateway's "Read-Only API" setting must be off for the Paper Account's login, or IBKR refuses even a What-if Check (error 321). Keep it on for the live login.

## Year Statements (Income tab)

For a Belgian tax return, the Income tab lists each calendar year of the Flex history: dividends, foreign and Belgian withholding tax, interest received and paid, and taxes on trades. "Statement" opens `/tax/<year>`, a printable page with dividends by country of the payer, withholding on interest, the TOB (from the Transaction Fees section, when the query has it) and realized P&L by Instrument Type, for information only. Every figure names its Flex section and fields. "CSV" downloads the same figures, one line each with its source (comma-separated, dot decimals, amounts in EUR at IBKR's rate of each day). The domain logic is `src/lib/tax/year-statement.ts`.

None of it is tax advice: the app gathers IBKR's figures and says nothing about what to declare or where. LYNX withholds the TOB at source and issues no Belgian tax certificate, so this is the nearest thing. Cash counts in the year it was paid (a later correction goes back to its payment year), trades in the year they were made.

Why on the Income tab and not a tab of its own: it is the same Flex income data (dividends, withholding, interest) the tab already shows for this year, looked at per calendar year; the full statement is its own page so it prints without the app around it. The query needs one more section for it: see [docs/flex-setup.md](docs/flex-setup.md), step 5.

## CSV export

The Trades tab downloads the Executions and the Cash Movements of a year, this year to date or any date range, as CSV; the Income tab downloads the Cash Movements. The files come from the same Flex history as the Trades tab, through `/export/executions` and `/export/cash-movements` (`?year=2024` or `?from=2024-01-01&to=2024-06-30`, and `&format=`).

- **Excel (Belgium)**, the default: `;` between fields, a decimal comma, and a UTF-8 byte order mark. That is what Excel expects on a Belgian (nl-BE or fr-BE) system, so the file opens by double-click with numbers as numbers and `€` intact. No `sep=;` line: with it, Excel ignores the byte order mark.
- **Standard CSV**: `,` and a decimal point, without the mark, for Google Sheets, Numbers or scripts.

Dates are ISO (YYYY-MM-DD), which Excel reads as dates in any locale. Amounts are Flex's own, in each row's currency, with a Base Currency column at that day's rate. Realized P&L is IBKR's FIFO figure for each Execution (`fifoPnlRealized`), not the Closed Trade P&L of the Trades tab. Executions in cash (`CASH`, currency conversions) have no Instrument Type. While earlier years are still being fetched from IBKR, a download that needs them says so instead.

## Income tab: projected dividends

Below this year's realized P&L and dividends, the Income tab estimates the dividends of the next 12 months (`src/lib/income/`). IBKR has no endpoint for it, so it is worked out from the Flex dividend history and the Instruments held now. For each held Stock or ETF that paid before, the frequency comes from the gaps between its last payments, and the last per-share amount from IBKR's description of the payment ("USD 0.25 PER SHARE"). The next pay months step on from the last one. The 12-month income is that amount times today's quantity for each payment expected, in the dividend's currency and in the Base Currency, with the yield on the Position's current value. A bar per month shows when it is expected. Amounts are gross, before withholding tax, and the section says it is an estimate based on past payments. An Instrument whose last payment is well past its rhythm is listed as not projected.

The holdings are IB Gateway's Positions when it is logged in to the Flex report's Account. Otherwise, as with the Paper Account, the section says so and uses the Flex report: its Open Positions (quantity and value) if the query has that section, else the Instruments of the last Flex day, whose last payment is then repeated as it was, without a yield. It lives on the Income tab because it is the forward view of the dividends shown there.

## Data

Trade Ideas (the Ideas tab) are saved as JSON files in `~/Library/Application Support/Trading App/trade-ideas/`, outside the repo, so they survive a fresh clone and are included in Time Machine backups. The Order Journal and the order settings live in the same folder (`order-journal/`, `orders.properties`). Set `TRADING_DATA_DIR` to use another folder. See ADR 0003.

## Test

```bash
npm test
```
