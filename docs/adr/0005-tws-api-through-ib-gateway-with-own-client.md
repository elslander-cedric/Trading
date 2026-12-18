---
status: accepted
---

# Move to the TWS API through IB Gateway, via a Java service

The app moves from the Client Portal Web API (ADR 0001) to the TWS API through IB Gateway on this Mac. The user wants IBKR's news and Briefing.com Analyst Actions in the Research Checklist, which only the TWS API offers. IBKR allows "only one brokerage session active at a time across all IB platforms" per username, and the user wants one username only, so the two gateways cannot run side by side. Everything therefore moves, and the Client Portal gateway is removed once each tab works on IB Gateway.

A Java service in `backend/` connects to IB Gateway with IBKR's official Java client (`TwsApi.jar`, API 1050.02, installed in `~/Applications/TWS API 1050.02`). It turns IBKR's callbacks into app-level JSON and talks to the Next.js server over our own WebSocket on 127.0.0.1: requests with replies, plus pushed updates such as connection status. The browser still talks only to Next.js.

- **Split:** Java owns everything that talks to IBKR: connection, pacing, account and positions, quotes, bars, scanner, search and news. Domain logic (Trade Ideas, the checklist, Performance from Flex, Closed Trades, Rebalance) stays in TypeScript for now. Orders (stage 2) and automation (stage 3) grow in Java.
- **Stack:** Java 25, Gradle with its wrapper, Javalin for the WebSocket server, Jackson for JSON and JUnit 5.
- **Safety:** the service sends IBKR requests only from an allow-list that holds no order calls until stage 2. IB Gateway's "Read-Only API" setting stays on until then as a second guard.
- **IBKR's client stays out of the repo.** Gradle reads `TwsApi.jar` and its `protobuf-java` jar from the installed folder, through a path in an uncommitted local settings file. The package is GPL v3. That is fine for this personal, unpublished app. Publishing the service would require GPL terms.

## Consequences

- The free next-earnings date (Client Portal snapshot field 7686) has no TWS API equivalent without a paid Wall Street Horizon subscription, which ADR 0004 rules out. The checklist shows it as not available.
- PortfolioAnalyst (`/pa/performance`, `/pa/allocation`) has no TWS API equivalent. Time-weighted and Money-weighted Return come from the Flex history plus the live account value, and are checked against PortfolioAnalyst before the switch. Allocation shows Instrument Type, sector and currency. Region and country are dropped, because the TWS API gives no company country.
- The daily login moves from the browser to IB Gateway's own window, still with 2FA.
- Stage 2 (orders) and stage 3 (automation) build on this connection.
- Account and Positions (2026-12-18) come from subscriptions the backend keeps open: `reqAccountUpdates` (the only request that gives Positions with market value, average cost and unrealized P&L; `reqPositions` gives only quantity and cost), `reqPnL` and `reqPnLSingle` for Daily P&L, streaming `reqMktData` per Position for Option Greeks and whether the market is closed, and `reqContractDetails` once per Stock to tell ETFs apart by stock type. Market data type 4 ("delayed-frozen") is requested, so the app gets live data where the Account has a subscription and delayed data otherwise, never paid snapshots. IBKR does not document the currency of `reqPnLSingle`; the backend places it by comparing its value with the Position's market value and leaves Daily P&L empty if neither currency fits.

## Considered Options

- A second username for IB Gateway, next to the Client Portal gateway: rejected, because the user wants one username.
- A hybrid with the Client Portal gateway in read-only mode for PortfolioAnalyst: rejected. It needs two logins a day and loses the earnings date anyway.
- Staying on the Client Portal gateway without news until stage 3: rejected by the user.
- `@stoqey/ib` (MIT, TypeScript) inside Next.js, or our own TypeScript protocol client: rejected. The user prefers Java for the backend, and IBKR's official Java client removes the need to implement the protocol.
