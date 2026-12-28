---
status: accepted
---

# Move to the TWS API through IB Gateway, via a Java service

The app moves from the Client Portal Web API (ADR 0001) to the TWS API through IB Gateway on this Mac. The user wants IBKR's news and Briefing.com Analyst Actions in the Research Checklist, which only the TWS API offers. IBKR allows "only one brokerage session active at a time across all IB platforms" per username, and the user wants one username only, so the two gateways cannot run side by side. Everything therefore moves, and the Client Portal gateway is removed once each tab works on IB Gateway.

A Java service in `backend/` connects to IB Gateway with IBKR's official Java client (`TwsApi.jar`, API 1050.02, installed in `~/Applications/TWS API 1050.02`). It turns IBKR's callbacks into app-level JSON and talks to the Next.js server over our own WebSocket on 127.0.0.1: requests with replies, plus pushed updates such as connection status. The browser still talks only to Next.js.

- **Split:** Java owns everything that talks to IBKR: connection, pacing, account and positions, quotes, bars, scanner, search and news. Domain logic (Trade Ideas, the checklist, Performance from Flex, Closed Trades, Rebalance) stays in TypeScript for now. Orders (stage 2) and automation (stage 3) grow in Java.
- **Stack:** Java 25, Gradle with its wrapper, Javalin for the WebSocket server, Jackson for JSON and JUnit 5.
- **Safety:** the service sends IBKR requests only from an allow-list that holds no order calls until stage 2. IB Gateway's "Read-Only API" setting stays on until then as a second guard.
- **IBKR's client stays out of the repo.** Gradle reads `TwsApi.jar` and its `protobuf-java` jar from the installed folder, through a path in an uncommitted local settings file. The package is GPL v3. The repo is public on GitHub since 2026-12-18 (the user's choice). It holds only our source, not IBKR's jars, but the Java service links IBKR's GPL client, so its source is under GPL v3 terms.

## Consequences

- The free next-earnings date (Client Portal snapshot field 7686) has no TWS API equivalent without a paid Wall Street Horizon subscription, which ADR 0004 rules out. The checklist shows it as not available.
- Snapshots ask for market data type 4 (delayed-frozen): real-time where subscribed, else delayed, else the last close. Without a real-time subscription the scanner still answers, with warning 492 that its ranking is not precise. The app shows the data type and that warning rather than buying data (ADR 0004).
- PortfolioAnalyst (`/pa/performance`, `/pa/allocation`) has no TWS API equivalent. Time-weighted and Money-weighted Return come from the Flex history plus the live account value, and are checked against PortfolioAnalyst before the switch. Allocation shows Instrument Type, sector and currency. Region and country are dropped, because the TWS API gives no company country.
- The daily login moves from the browser to IB Gateway's own window, still with 2FA.
- Stage 2 (orders) and stage 3 (automation) build on this connection.
- Account and Positions (2026-12-18) come from subscriptions the backend keeps open: `reqAccountUpdates` (the only request that gives Positions with market value, average cost and unrealized P&L; `reqPositions` gives only quantity and cost), `reqPnL` and `reqPnLSingle` for Daily P&L, streaming `reqMktData` per Position for Option Greeks and whether the market is closed, and `reqContractDetails` once per Stock to tell ETFs apart by stock type. Market data type 4 ("delayed-frozen") is requested, so the app gets live data where the Account has a subscription and delayed data otherwise, never paid snapshots. IBKR does not document the currency of `reqPnLSingle`; the backend places it by comparing its value with the Position's market value and leaves Daily P&L empty if neither currency fits.

## Everything but PortfolioAnalyst (2026-12-18)

The Account status line, Rebalance, the Ideas tab's held quantity, "start from a Position" and sizing rates, and the Performance chart's benchmark closes now come from the backend's existing `portfolio` and `dailyBars` requests; no new request was needed. Rebalance tells ETFs from Stocks by the stock type the `portfolio` reply already carries, instead of Client Portal's `/trsrv/secdef`. Only PortfolioAnalyst (Performance and Allocation) still reads the Client Portal gateway. This matters because the two gateways can be logged in to different accounts: with the Client Portal gateway on the live account and IB Gateway on paper, the app showed the live Account until this move.

## Performance and Allocation without PortfolioAnalyst (2026-12-18)

The Time-weighted Return is the chain of daily returns from Flex's Change in NAV: (end − start − deposits) / (start + deposits), a deposit counting from the start of its day. That is how IBKR computes it. Checked on 2026-12-18 against PortfolioAnalyst's 1Y and YTD series for the live Account: all 261 days up to 17 December agree within 0.000001 % (1Y to 17 December: 31.658318 % both), and the monthly returns for January to November 2026 agree to the sixth decimal. The only gaps are today, where PortfolioAnalyst took the intraday value at another moment, and PortfolioAnalyst's first, partial month, which it starts one day before its own cumulative series. The Money-weighted Return is the internal rate of return over calendar days of the opening value, deposits and withdrawals, and the closing value, shown over the period, not per year. PortfolioAnalyst's API returns only the method set in its settings (TWR here), so the MWR is checked by hand-worked unit tests, not against IBKR. Today's point uses IB Gateway's Net Liquidation Value, but only when IB Gateway's account id equals the Flex report's: the Flex history stays on the live Account by the user's choice, and a Paper Account's value is never put after it.

Allocation takes its sector from `reqContractDetails`' industry, which the backend's `contracts` request now returns with category and the Underlying's contract id. IBKR gives no industry for ETFs, ETCs, Options or CFDs; Options and CFDs use their Underlying's, ETFs form one slice, and anything else left without one is shown as not classified.

## News and Analyst Views (2026-12-18)

The Research Checklist's two news steps are headlines only, never article bodies: Analyst Views are the last 90 days of Briefing.com Analyst Actions (BRFUPDN), News the last 7 days of Briefing.com General Market Columns (BRFG) and Dow Jones Newsletters (DJNL). The app first asks IB Gateway which providers the account has and requests only those, because asking for a missing one fails the whole request (IBKR error 321). A missing provider shows as "Not available on this account". The Paper Account had all three on 2026-12-18. DJNL returned no headlines for any single stock tried, so in practice News is BRFG's company columns, which appear mostly around results.

These providers file headlines under the US listing only: on 2026-12-28 ASML in Amsterdam had none in 90 days and ASML on NASDAQ had two. ASML's Amsterdam and Frankfurt listings therefore ask for the NASDAQ listing's headlines, and each source says so. The pairs are a hand-kept list by contract id in `src/lib/ideas/news.ts`, because matching on ticker or name could pick another company.

## Move complete (2026-12-18)

Every tab now runs on IB Gateway through the backend, and the Client Portal gateway is gone from the code: its client (`src/lib/ibkr/`), `IBKR_GATEWAY_URL` and its login and restart steps in `scripts/start.sh`. The script now checks that IB Gateway is listening on `IB_PORT`, opens the IB Gateway app if it is not, and passes `IB_PORT` to the backend. The Flex Web Service is separate from both gateways and stays: the Flex history remains on the live Account by the user's choice.

## Considered Options

- A second username for IB Gateway, next to the Client Portal gateway: rejected, because the user wants one username.
- A hybrid with the Client Portal gateway in read-only mode for PortfolioAnalyst: rejected. It needs two logins a day and loses the earnings date anyway.
- Staying on the Client Portal gateway without news until stage 3: rejected by the user.
- `@stoqey/ib` (MIT, TypeScript) inside Next.js, or our own TypeScript protocol client: rejected. The user prefers Java for the backend, and IBKR's official Java client removes the need to implement the protocol.
