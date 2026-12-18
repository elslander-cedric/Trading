# Order wizard: data sources for each input

Research note. Access date for all sources: **2026-11-29**.
Scope: where the inputs for a guided order flow can come from, what each costs and what it requires. The inputs are market context, news, screeners/scanners, technical analysis, fundamental analysis, the earnings calendar, analyst ratings, and forecasts/price targets. Order placement (stage 2) is not built yet. The wizard ends in the existing design: Order Review with a What-if Check, behind the guards in ADR 0002.
Baseline: the app talks to the IBKR Client Portal Web API through the local gateway (ADR 0001). The spike needed no paid market-data subscription for accounts, positions, ledger and P&L.

Nothing was signed up for, bought or called on the live Account. Every claim below comes from a vendor's own docs, pricing page, spec or source code. Where a page could not be read, that is said.

---

## 1. Summary of top findings

1. **The Web API covers the price side of the wizard, and none of the research side.** It has scanners (`/iserver/scanner/params`, `/iserver/scanner/run`), snapshots, OHLC history, contract info and the What-if Check [I3][I4][I9][I12][I15]. IBKR's own OpenAPI spec (178 paths) has **no news, no fundamentals, no analyst-estimate and no analyst-rating endpoint** [I2].
2. **IBKR has removed fundamentals from its APIs.**
   - The Web API changelog of 2026-01-06 says P/E, market cap, EPS, beta, dividend yield and ex-date "are deprecated and no longer available via API" [I7].
   - TWS API 10.47 removed `reqFundamentalData` and the `FUNDAMENTAL_RATIOS` tick (the old Reuters/Refinitiv feed) [T7].
   - `/hmds/scanner` was deprecated and dropped from the docs on 2026-09-09 [I5], and `/hmds/history` on 2025-11-18 [I6].
3. **News and the Wall Street Horizon (WSH) event calendar are TWS-API-only, except for a few snapshot fields.**
   - News (Briefing.com analyst actions and general columns, plus Dow Jones newsletters, free; Benzinga USD 35/month) needs the TWS API [T1][G7][P2].
   - WSH costs USD 49/month (retail, "API") and is documented for the TWS API [T3][P2]. The Web API snapshot does carry WSH fields such as "Upcoming Earnings" (7686), but they need the WSH subscription [I10].
   - Both fit the stage-3 move to `ib_async` in ADR 0001, not stage 2.
4. **The useful technical inputs are already in the Web API snapshot,** with no indicator API needed:
   - EMA(20/50/100/200) and price-vs-EMA, 52-week high/low, 90-day average volume [I10]
   - 30-day historical volatility, option implied volatility, put/call ratios [I10]
   - industry/category [I10]

   Anything else (RSI, MACD, ATR, Bollinger) is computed locally from `/iserver/marketdata/history` bars, because IBKR says studies "are not available from the API" [I13]. MIT-licensed TypeScript libraries exist for this (§5).
5. **Market data for the API is not the same as data on IBKR's own platforms.**
   - Without a subscription the API returns delayed data (15–20 min), or "N" for not subscribed [I11][G4].
   - A **Market Data API Acknowledgement** must be signed in Client Portal [G10].
   - IBKR classifies every user as **Professional by default** [G9]. Non-pro prices only apply after the user changes that status.
   - LYNX clients use the same Client Portal subscription pages, with a USD 200 minimum equity for introducing-broker clients [L1][G2].
6. **The cheapest real-time setup for the user's markets (non-pro, per IBKR's pricing page)** [P1]:
   - US stocks and options: US Securities Snapshot and Futures Value Bundle (USD 10, waived at USD 30 commissions/month) plus the US Equity and Options Add-On Streaming Bundle (USD 4.50).
   - European stocks: Europe Equity and Derivative Display Value Bundle (EUR 12.50, waived at USD 35 commissions/month; includes "Euronext Basic"). Or Euronext Legacy Retail Cash & Indices (L2), EUR 3.00. Germany's Xetra L1 is EUR 16.25.
7. **For the research inputs, a third-party API is needed.**
   - **SEC EDGAR** is free for US filings and XBRL financials [X1].
   - **Finnhub's free tier** gives recommendation trends, US earnings dates (1 month), basic financials and North American company news at 60 calls/min. Price targets, estimates and news sentiment are paid (USD 75/month/market for estimates) [F1][F2].
   - For **European coverage** of fundamentals, estimates and earnings dates in one plan, the candidates are **EODHD Fundamentals** (EUR 59.99/month) [E1][E2] and **FMP Ultimate** (USD 139/month, or USD 99/month billed yearly) [M1].
   - Every vendor's personal plan forbids redistributing or showing the data to others [F3][M2][E3][W1][N1].
8. **The What-if Check is a single POST** (`/iserver/account/{id}/orders/whatif`). It takes the same body as order placement and returns cost, commission, equity, initial/maintenance margin and the position change, plus `warn`/`error` [I15][I16]. It needs a snapshot request for the instrument first [I15].

---

## 2. What the IBKR Client Portal Web API exposes, per wizard input

Base: Client Portal Gateway `https://localhost:5000/v1/api` (5055 in this app). Global pacing is 10 req/s. A violating IP goes to a "penalty box for 15 minutes", and repeat violators can be blocked permanently [I14].

| Wizard input | Web API? | Endpoint(s) and what they return | Needs a subscription? |
|---|---|---|---|
| **Scanner / screener** | **Yes** | `GET /iserver/scanner/params`: XML-derived lists of `scan_type_list`, `instrument_list`, `filter_list` and `location_tree` [I3]. `POST /iserver/scanner/run` takes `instrument`, `type`, `location` and `filter[]`, and returns up to **50 contracts** (symbol, conid, company name, listing exchange, `scan_data`) [I4]. `/hmds/scanner` is deprecated and gone from the docs [I5]. | Per the TWS docs, scanners need no subscription, "however to use filters, market data subscriptions are generally required" [T5]. Pacing: params **1 req/15 min** (cache it), run **1 req/s** [I14]. |
| **Market context** (index levels, movers) | **Yes** | Snapshot of index/ETF conids (e.g. the Benchmarks IWDA/SXR8), plus scanner types such as `TOP_PERC_GAIN` [I4][I9] | Delayed without a subscription [I11] |
| **Quote snapshot** | **Yes** | `GET /iserver/marketdata/snapshot?conids=…&fields=…`. Needs a prior `/iserver/accounts` call and a "pre-flight" request. The first call returns no data [I9][I20]. At most **100 conids and 50 fields** per call [I8]. Field `6509` says whether data is real-time (R), delayed (D), frozen (Z/Y) or not subscribed (N), and "O" means the API acknowledgement is missing [I11]. | L1 for the exchange. Otherwise delayed 15–20 min where the exchange allows it [I11][P1] |
| **Technicals: ready-made fields** | **Partly** | Snapshot fields [I10]: `7674`–`7677` EMA(200/100/50/20); `7678`/`7679`/`7724`/`7681` price/EMA %; `7293`/`7294` 52-week high/low; `7282` 90-day average volume; `7087` 30-day historical volatility; `7283` option implied vol; `7084` IV/HV; `7085`/`7086`/`7285` put/call ratios; `7280`/`7281` industry/category; `7671`/`7672` dividends next/last 12 months. | Same as the quote |
| **Technicals: history bars** | **Yes** | `GET /iserver/marketdata/history?conid&period&bar&outsideRth&startTime` returns OHLCV bars (`o,h,l,c,v,t`) and `mdAvailability`. **Max 1,000 points** per request. Periods run up to 15y with weekly bars, or 1y/2y/3y with daily bars [I12]. Pacing: **10 req/s or 50 req/min** [I12][I5]. IBKR: studies and indicators "are not available from the API" [I13]. | L1 covers "historical bar data" [G8] |
| **Contract info** | **Yes** | `/iserver/contract/{conid}/info`, `/trsrv/secdef`, `/iserver/secdef/search`, plus rules and trading schedule [I1][I17]. Snapshot `7768` hasTradingPermissions and `7184` canBeTraded [I10]. | No |
| **News** | **No** | No news path in the Web API spec [I2]. The `/fyi/*` endpoints are account notifications, not market news [I14]. News exists only in the **TWS API** (`reqNewsProviders`, `reqHistoricalNews`, `reqNewsArticle`, live headlines) [T1][T2]. | TWS API: Briefing.com Analyst Actions (BRFUPDN), Briefing.com General Market Columns (BRFG) and Dow Jones Newsletters (DJNL) are free by default. Benzinga via API is USD 35/month (retail) [T1][G7][P2]. |
| **Fundamentals** (P/E, EPS, statements) | **No** | Deprecated and "no longer available via API" (2026-01-06) [I7]. Not in the spec [I2]. TWS API 10.47 removed `reqFundamentalData` [T7]. | n/a |
| **Earnings calendar / corporate events** | **Partly** | Snapshot fields `7683`–`7690` (upcoming/recent earnings, analyst meeting, misc event and its date), each marked "Requires Wall Street Horizon subscription" [I10]. The full calendar (`reqWshMetaData` / `reqWshEventData`) is **TWS API only** [T3][T4]. | WSH Corporate Event Data for Retail users (API): **USD 49/month**. Institutional: USD 149/month [P2] |
| **Analyst ratings / price targets / estimates** | **No** | No endpoint in the spec [I2]. The only IBKR route to analyst actions is the free Briefing.com BRFUPDN headline feed, via the TWS API [T1]. | n/a |
| **"Forecasts"** | **Beware the name** | `/forecast/*` paths are ForecastEx **event contracts** (prediction markets), not price forecasts [I2][I1] | n/a |
| **What-if Check** (last step) | **Yes** | `POST /iserver/account/{accountId}/orders/whatif` takes the same body as Place Order. Only one order ticket per request "unless constructing a bracket" [I16]. It returns `amount` (amount, commission, total), `equity`, `initial`, `maintenance` and `position` (current/change/after), plus `warn`/`error`. It needs a snapshot for the instrument first, and message suppression affects it [I15]. The sample `warn` is IBKR's own "no market data" warning [I15]. | No |
| Regulatory snapshot (US stocks only) | Yes, **paid per call** | `GET /md/regsnapshot`: **USD 0.01 per request** on live and paper, unless the US network is subscribed [I18][G5] | Avoid in loops |

Other constraints:
- WebSocket market data (`smd`) requests stop after 10 minutes and must be re-sent [I19].
- `/iserver/account/orders` and `/trades` are paced at 1 req/5 s [I14].

### Subscriptions, prices and LYNX

Requirements to get API market data [G1][G2][G10]:
- An "IBKR PRO account type". The LYNX Account already gets data through the gateway (ADR 0001).
- Minimum equity: **USD 500** for individual accounts and **USD 200 for introducing-broker clients**. LYNX states USD 200 [L1].
- The subscription bought in Client Portal → Settings → Market Data Subscriptions.
- The **Market Data API Acknowledgement** signed there. Without it, requests come back as "not subscribed" [G10].

Billing [G3][P1][L1]:
- Billed per calendar month and **not pro-rated**.
- IBKR retains 5–10% of the fees.
- LYNX cancels all subscriptions if the user doesn't log in for 60 consecutive days [L1].

API data vs platform data: free on-platform data (for example IBKR's free non-consolidated US quotes from Cboe One/IEX) may not be available through the API, because "data on the API is considered off-platform" [G4][P1]. Whether those free US quotes reach the Web API is **unconfirmed** (§8).

Professional status: "By default, all users are classified as Professional Market Data users". The user must update it in Client Portal to get non-pro prices [G9].

Selected non-pro monthly prices from IBKR's pricing page [P1] (Pro in brackets):

| Package | Non-pro | Notes |
|---|---|---|
| US Securities Snapshot and Futures Value Bundle | USD 10.00 + USD 0.01/snapshot | Waived at **USD 30 commissions/month**. Snapshots capped at the streaming equivalent |
| US Equity and Options Add-On Streaming Bundle | USD 4.50 (Pro 125.00) | Network A, B, C and OPRA. Requires the bundle above |
| NYSE (A) / Network B / NASDAQ (C) L1, each | USD 1.50 | Pro 45 / 25 / 25 |
| OPRA (US options) L1 | USD 1.50 (Pro 32.75) | Waived at USD 20 commissions/month |
| Cboe One L1 | USD 1.00 | |
| Europe Equity and Derivative Display Value Bundle | EUR 12.50 | Waived at USD 35 commissions/month. Includes Borsa Italiana, Eurex Retail Europe, **Euronext Basic**, Cboe Europe, Nordic, Tradegate, Turquoise |
| Euronext Legacy Retail Cash & Indices (L2) | EUR 3.00 | Per LYNX, derivatives moved out of it on 1 Oct 2026 into the free Euronext Group Retail Derivatives package [L1] |
| Euronext Cash L1 | Pro only, EUR 91.50 | |
| Spot Market Germany (Frankfurt/Xetra) L1 | EUR 16.25 (Pro 78.50) | |
| Cboe EU Equities L1 / Alternative European Equities L1 | Fee waived | |
| LSE UK L1 | GBP 1.00 (Pro 56.00) | |
| SIX Swiss Exchange L1 | CHF 6.50 (Pro 34.50) | |

Delayed data without a subscription [P1]:
- 15 minutes for Euronext, Xetra, LSE, SIX and Eurex.
- 15–20 minutes in general [I11].

Research subscriptions on IBKR's Research & News page [P2], monthly:
- Wall Street Horizon Corporate Event Data, retail (API): **USD 49**
- Benzinga Breaking News API, retail: **USD 35**
- Morningstar reports (retail): USD 15
- TipRanks Premium: USD 29.99
- Dow Jones Institutional News: USD 78

LSEG StreetEvents Calendar, Reuters News and LSEG Briefs are listed as complimentary. Those are on-platform research, with no API documented for them.

**Whether LYNX clients can buy the research subscriptions (WSH, Benzinga) is not confirmed.** LYNX's market-data page covers only market-data packages [L1].

---

## 3. Third-party APIs that fill the gaps

Each vendor's free tier and paid entry point, with what it covers for the wizard. "EU" means Euronext/Xetra/LSE-listed stocks. Prices are monthly unless stated.

| Vendor | Earnings calendar | Analyst ratings / price targets | Estimates | News (+ sentiment) | Screener | Fundamentals | EU coverage | Free tier | Paid |
|---|---|---|---|---|---|---|---|---|---|
| **SEC EDGAR** (data.sec.gov) [X1][X2][X3] | No | No | No | No (filings feed) | No | **Yes**: XBRL company facts, concepts, frames; submissions | US filers only | Free, no key. **10 req/s**, User-Agent declared with a contact. No CORS | Free |
| **filings.xbrl.org** [X4] | No | No | No | No | No | ESEF/UKSEF annual reports as xBRL-JSON | **EU/UK** (incomplete; Germany and Ireland hard to get) | JSON API, "no restrictions" on use | Free |
| **Finnhub** [F1][F2][F3] | **Free: 1 month (US)**. Paid: 10–20 yrs | Recommendation trends **free**. Price target, upgrades/downgrades **premium** | Premium | Company news **free (North America only, 1 yr)**. Market news free. **News sentiment premium** | No (US symbol lists only) | Basic financials (P/E, margins, 52w) free. Statements premium | Paid plans per market; international market data lists Euronext, Deutsche Börse, LSE | **60 calls/min**, plus a 30 calls/s cap on every plan | Estimates USD 75/mo/market (Estimates 1) or 200 (2). Fundamentals USD 50 or 200/mo/market. Market data USD 49.99–199.99. All-in-One USD 3,500/mo |
| **Financial Modeling Prep (FMP)** [M1][M2] | Basic: 1 month, ~87 symbols. Starter: US. Premium: US/UK/CA. **Ultimate: global** | Price-target consensus and analyst grades: Starter US → **Ultimate global** | Starter US annual → Ultimate global | Stock news from Starter (1 yr) | Screener from Starter (US) → **Ultimate global** | Statements and ratios: US (Starter) → global (Ultimate) | **Ultimate only** | **250 calls/day**, 500 MB/30 d, ~87 sample symbols | Starter USD 29 (19 yearly), Premium 69 (49), **Ultimate 139 (99)** |
| **Alpha Vantage** [A1][A2] | `EARNINGS_CALENDAR` (3/6/12 months) | No dedicated endpoint found | `EARNINGS_ESTIMATES` | `NEWS_SENTIMENT`, marked **Premium** | No | `OVERVIEW` is marked premium. Statements free | Daily prices for `.LON`, `.DEX` etc. | **25 requests/day** | USD 49.99/mo (75 req/min) up to 249.99 (1,200 req/min) |
| **Massive (formerly Polygon)** [K1] | Via partner data | **Benzinga partner dataset USD 99/mo** (news and analyst ratings) | Via Benzinga | Benzinga USD 99/mo | No | Financials & Ratios USD 29/mo | **US only** ("All US Stocks Tickers") | Stocks Basic: 5 calls/min, end-of-day, 2 yrs | Starter USD 29 (15-min delayed), Developer 79, Advanced 199 (real-time). "Individual use only" |
| **Tiingo** [N1] | No | No | No | Tiingo News (3 months history) | No | Fundamentals add-on (5 yrs on free) | EOD for "global securities" | 50 req/hour, 1,000/day, 500 symbols/month | Power USD 30/mo (300/yr). Internal commercial USD 50/mo |
| **EODHD** [E1][E2][E3] | Corporate calendar (earnings/IPOs/splits) in Fundamentals and All-in-One, **global**. Add-on EUR 19.99 | `WallStreetTargetPrice` (average analyst target) in fundamentals | EPS estimates and earnings trend (estimate avg/low/high, revisions) | News and **sentiment on all plans incl. free** | Screener in EOD+Intraday and All-in-One | Global statements, highlights, valuation | **Yes (US, UK, EU, Asia)** | 20 calls/day, 1 yr EOD | EOD EUR 19.99, EOD+Intraday 29.99, **Fundamentals 59.99**, All-in-One 99.99 (yearly: 2 months free) |
| **Twelve Data** [W1] | Earnings from Grow | **Recommendations, price target, analyst ratings: Ultra only** | Ultra only | — | Market movers from Pro | Statements from Pro | Cboe Europe add-on | 8 credits/min, 800/day | Grow USD 29, Pro 99, Ultra 329 |

Licensing for personal use, quoted where it matters:
- **Finnhub:** you may not "redistribute or share access to data or derived results from the data … with anyone", and every plan "is strictly for personal use unless explicitly stated otherwise" [F3].
- **FMP:** displaying or redistributing requires "a specific Data Display and Licensing Agreement" [M1]. Personal use "does not include the right to provide or make available to any other person" FMP data or output that reproduces it [M2].
- **EODHD:** Non-Professional users may use data "solely in a personal capacity" and may not redistribute or display it [E3].
- **Twelve Data:** individual plans are "licensed for personal or internal use: the data stays with you" [W1].
- **Tiingo:** "Internal Use Only" [N1].
- **Massive:** "Individual use only" [K1].
- **Alpha Vantage:** realtime and delayed US data are offered "for your personal use" [A1]. The ToS is a PDF the fetcher couldn't parse.

All of these fit a single-user app on the user's own Mac. None allow sharing screenshots or exports of the data with others.

---

## 4. Wizard steps mapped to sources

| Wizard step | Primary source | Fallback / add-on |
|---|---|---|
| 1. Market context | Web API snapshots of index ETFs and the Benchmarks. Scanner `TOP_PERC_GAIN`/`TOP_PERC_LOSE` per location [I4][I9] | Finnhub market news (free) [F2] |
| 2. Idea sourcing (screener) | Web API scanner. Cache `/params` (1 per 15 min). Up to 50 results per run [I3][I4][I14] | FMP/EODHD screener for fundamental filters on EU stocks [M1][E1] |
| 3. Instrument check | `/iserver/contract/{conid}/info`, `/trsrv/secdef`, snapshot `7768`/`7184` [I10][I17] | — |
| 4. Technicals | Snapshot EMA/52w/HV/IV fields, plus local indicators on history bars [I10][I12] | — |
| 5. Fundamentals | SEC EDGAR for US (free) [X1]. EODHD or FMP Ultimate for EU [E2][M1] | filings.xbrl.org for EU annual reports [X4] |
| 6. Upcoming results | Finnhub free calendar (US, 1 month) [F2]. EODHD calendar for EU [E1] | WSH via IBKR (USD 49): snapshot fields `7686`/`7684` in the Web API, full calendar via the TWS API [I10][T3][P2] |
| 7. Analyst views / targets | Finnhub recommendation trends (free) [F2] | Finnhub Estimates (USD 75/mo/market), FMP, EODHD `WallStreetTargetPrice` [F1][M1][E2] |
| 8. News | Finnhub company news (free, North America) [F2] | EODHD news + sentiment [E1]. TWS API Briefing/Benzinga later [T1]. Built on 2026-12-18 with the TWS API's free providers (ADR 0005) |
| 9. Order build + guards | App-side: Defined Risk, Order Value Limit, no market orders (ADR 0002) | — |
| 10. What-if Check → Order Review → Order Journal | `POST …/orders/whatif` [I15][I16] | — |

---

## 5. Technical indicators: compute locally

Local computation is the better choice:
- The Web API already returns OHLCV bars [I12].
- IBKR explicitly does not serve studies through the API [I13].
- Third-party indicator APIs are paid (Finnhub technical indicators are premium [F2]; FMP indicators are limited below Ultimate [M1]) or tightly rate-limited (Alpha Vantage, 25/day [A1]).
- Computing locally keeps the price series identical to what the Order Review shows.

Constraints to design around [I12][I5][I13]:
- 1,000 points per request.
- 50 req/min.
- Daily bars up to 3y, weekly up to 15y.
- Bars of 30 s or less older than six months are unavailable.
- Expired options have no history.
- Combos have no native history; IBKR sums the legs.

So for options, compute indicators on the Underlying.

JavaScript/TypeScript libraries (from GitHub and npm, checked 2026-11-29):

| Library | Repo | License | Latest | Notes |
|---|---|---|---|---|
| trading-signals | https://github.com/bennycode/trading-signals | MIT (npm) | 8.4.1, pushed 2026-11-27 | TypeScript, streaming updates, actively maintained [J2] |
| indicatorts | https://github.com/cinar/indicatorts | MIT | 2.6.1, pushed 2026-11-24 | TypeScript, zero dependencies, includes backtesting [J3] |
| technicalindicators | https://github.com/anandanand84/technicalindicators | MIT | 3.1.0, last push 2022-11 | Widely used, includes candlestick patterns, but unmaintained [J1] |
| tulipnode | https://github.com/TulipCharts/tulipnode | LGPL-3.0 | last push 2023-06 | Native C bindings. Awkward in Next.js server code [J4] |

Recommendation: `trading-signals` or `indicatorts`. Both are pure TypeScript, MIT licensed and maintained. Cross-check a few values against IBKR's own `EMA(20/50/200)` fields [I10].

---

## 6. Constraints worth flagging

- **Pacing (Web API)** [I14][I12]:
  - Global 10 req/s, with a 15-minute penalty box (repeat offenders can be blocked permanently).
  - Scanner params 1/15 min, scanner run 1/s, history 50/min, snapshot 10/s.
  - Cache scanner params and history bars. Throttle the wizard so one session never bursts.
- **Snapshot pre-flight:** the first snapshot call returns nothing, so the wizard must "warm" each conid before it shows prices or runs the What-if Check [I9][I15].
- **Delays without subscriptions:** 15–20 min delayed, or "N" [I11]. The wizard should show field `6509` next to every price, and warn when the limit price is set against delayed data.
- **Professional by default:** all prices above assume the user is set to Non-Professional [G9].
- **Regulatory snapshots cost USD 0.01 each** [I18]. The app must never call `/md/regsnapshot` in a loop.
- **Third-party rate limits on free tiers:**
  - Finnhub 60/min [F1]
  - FMP 250/day [M1]
  - Alpha Vantage 25/day [A1]
  - Tiingo 50/hour [N1]
  - EODHD 20/day [E1]
  - Massive 5/min [K1]
  - SEC 10/s [X2]
- **Redistribution:** every personal licence forbids sharing the data or "derived results" [F3][M2][E3]. That covers exported checklists and screenshots.
- **Symbol mapping:** third parties key on ticker+exchange (e.g. `.DEX`, `.LON` at Alpha Vantage [A2]) or ISIN, while IBKR keys on conid. The wizard needs a mapping step (conid → ISIN/symbol+exchange via `/trsrv/secdef`) and must handle misses.
- **SEC User-Agent:** SEC asks automated clients to declare a User-Agent with a company name and admin contact email [X3]. The user must choose that value. The app must not insert the user's email itself.
- **Not investment advice:** vendors disclaim advice in their terms (FMP: data "should not be considered as advice or recommendations for trading" [M1]). The wizard should present each input as a checklist item with its source and timestamp, never as a "buy/sell" verdict or a score that tells the user what to do. The user ticks each step and decides. Analyst ratings and targets are shown as third-party opinions with the provider's name. The regulatory definition of investment advice (MiFID II art. 4(1)(4)) could not be fetched from EUR-Lex in this pass.

---

## 7. Practical implication for the app

- **Stage 2 (Web API only, no new cost):** scanner, snapshot (including EMA/52w/HV/IV), history with local indicators, contract checks and the What-if Check cover steps 1–4, 9 and 10.
- **Add one research API:**
  - Finnhub free covers US earnings dates, recommendation trends and US news at no cost.
  - For EU-listed stocks the realistic options are EODHD Fundamentals (EUR 59.99) or FMP Ultimate (USD 99–139).
  - SEC EDGAR is a free supplement for US fundamentals.
- **Later (stage 3, TWS API via `ib_async`):** IBKR news (free Briefing.com analyst actions, Benzinga USD 35) and the full WSH calendar (USD 49) become reachable, if LYNX sells those subscriptions.

---

## 8. Unconfirmed items and gaps

- Which **scanner types and filters** the Account actually gets: only a live `GET /iserver/scanner/params` will tell (1 call per 15 min). Not called, because this pass was web-only.
- Whether **free US non-consolidated quotes** (Cboe One/IEX) reach the Web API, or only IBKR's own platforms [G4][P1].
- Whether **history bars** come back for European stocks without a subscription (delayed) or not at all. Test with `mdAvailability` in the response [I12].
- Whether **LYNX sells research subscriptions** (WSH, Benzinga) and at the same prices [P2][L1].
- Whether the WSH snapshot fields (`7683`–`7690`) are filled by the "(API)" WSH subscription in the **Web API**, or only for the TWS API [I10][T3].
- Alpha Vantage's terms of service (PDF) couldn't be parsed. Its premium page refers to personal use only [A1].
- Finnhub's pricing page is rendered client-side. The figures above come from the page's own embedded price data and its JS bundle [F1], not from a rendered page.
- `/hmds/scanner`: deprecated and removed from the docs [I5]. Don't build on it, even if the old gateway build still answers.

---

## 9. Sources

All accessed 2026-11-29.

**IBKR Web API**
- [I1] Web API documentation index: https://www.interactivebrokers.com/docs/web-api/llms.txt
- [I2] Web API OpenAPI 3.1 spec (178 paths; no news/fundamentals/analyst paths; `/forecast/*` = event contracts): https://www.interactivebrokers.com/docs/openapi/api-reference.json
- [I3] Iserver Scanner Parameters: https://www.interactivebrokers.com/docs/web-api/v1/endpoints/scanner/iserver-scanner-parameters.md
- [I4] Iserver Market Scanner: https://www.interactivebrokers.com/docs/web-api/v1/endpoints/scanner/iserver-market-scanner.md
- [I5] Changelog 2026-09-09 (`/hmds/scanner` deprecated; history pacing 10/s or 50/min): https://www.interactivebrokers.com/docs/web-api/changelog/2026/9/9.md
- [I6] Changelog 2025-11-18 (`/hmds/history` deprecated): https://www.interactivebrokers.com/docs/web-api/changelog/2025/11/18.md
- [I7] Changelog 2026-01-06 (fundamental data tags deprecated): https://www.interactivebrokers.com/docs/web-api/changelog/2026/1/6.md
- [I8] Changelog 2025-12-10 (snapshot 100 conids / 50 fields): https://www.interactivebrokers.com/docs/web-api/changelog/2025/12/10.md
- [I9] Live Market Data Snapshot: https://www.interactivebrokers.com/docs/web-api/v1/endpoints/market-data/live-market-data-snapshot.md
- [I10] Market Data Fields: https://www.interactivebrokers.com/docs/web-api/v1/endpoints/market-data/market-data-fields.md
- [I11] Market Data Availability: https://www.interactivebrokers.com/docs/web-api/v1/endpoints/market-data/market-data-availability.md
- [I12] Historical Market Data: https://www.interactivebrokers.com/docs/web-api/v1/endpoints/market-data/historical-market-data.md ; reference: https://www.interactivebrokers.com/docs/web-api/api-reference/trading/trading-market-data/get-md-history.md
- [I13] Unavailable Historical Data: https://www.interactivebrokers.com/docs/web-api/v1/endpoints/market-data/unavailable-historical-data.md
- [I14] Pacing Limitations: https://www.interactivebrokers.com/docs/web-api/v1/pacing-limitations.md
- [I15] Preview Order / WhatIf Order: https://www.interactivebrokers.com/docs/web-api/v1/endpoints/orders/preview-order-what-if-order.md
- [I16] New Order Preview (reference): https://www.interactivebrokers.com/docs/web-api/api-reference/trading/trading-orders/preview-margin-impact.md
- [I17] Contract information by Contract ID: https://www.interactivebrokers.com/docs/web-api/v1/endpoints/contract/contract-information-by-contract-id.md
- [I18] Regulatory Snapshot: https://www.interactivebrokers.com/docs/web-api/v1/endpoints/market-data/regulatory-snapshot.md
- [I19] Changelog 2026-04-14 (`smd` stops after 10 min): https://www.interactivebrokers.com/docs/web-api/changelog/2026/4/14.md
- [I20] Top-of-Book Snapshots guide: https://www.interactivebrokers.com/docs/web-api/trading/market-data/top-of-book-snapshots.md

**IBKR TWS API**
- [T1] Market News through the API: https://www.interactivebrokers.com/docs/tws-api/doc/news/introduction.md
- [T2] Historical News: https://www.interactivebrokers.com/docs/tws-api/doc/news/historical-headlines.md
- [T3] Calendar Event Data through WSH: https://www.interactivebrokers.com/docs/tws-api/doc/wall-street-horizon/introduction.md
- [T4] WSH Event Data: https://www.interactivebrokers.com/docs/tws-api/doc/wall-street-horizon/event-data.md
- [T5] Understanding Market Scanners: https://www.interactivebrokers.com/docs/tws-api/doc/market-scanner/understanding-market-scanners.md
- [T6] Market Data Limitations: https://www.interactivebrokers.com/docs/tws-api/doc/md/market-data-limitations.md
- [T7] TWS 2026 API Production Release Notes (API 10.47, "De-Supported Fundamentals Data Request"): https://www.ibkrguides.com/releasenotes/prod-2026.htm

**IBKR market data (general) and pricing**
- [G1] Market Data Requirements: https://www.interactivebrokers.com/docs/general/market-data-subscriptions/market-data-requirements.md
- [G2] Minimum Equity Balance Requirements: https://www.interactivebrokers.com/docs/general/market-data-subscriptions/market-data-subscription-minimum-equity-balance-requirements.md
- [G3] Market Data Costs and Fees: https://www.interactivebrokers.com/docs/general/market-data-subscriptions/market-data-costs-and-fees.md
- [G4] TWS Data vs API Data: https://www.interactivebrokers.com/docs/general/market-data-subscriptions/tws-data-vs-api-data.md
- [G5] Regulatory Snapshots: https://www.interactivebrokers.com/docs/general/market-data-subscriptions/regulatory-snapshots.md
- [G6] Popular Market Data Subscriptions: https://www.interactivebrokers.com/docs/general/market-data-subscriptions/popular-market-data-subscriptions/introduction.md
- [G7] News Data: https://www.interactivebrokers.com/docs/general/market-data-subscriptions/popular-market-data-subscriptions/news-data.md
- [G8] Understanding Market Data Subscriptions: https://www.interactivebrokers.com/docs/general/market-data-subscriptions/understanding-market-data-subscriptions.md
- [G9] Professional vs Non-Professional: https://www.interactivebrokers.com/docs/general/market-data-subscriptions/professional-vs-non-professional.md
- [G10] Market Data API Acknowledgement: https://www.interactivebrokers.com/docs/general/market-data-subscriptions/compliance-requirements-for-api-market-data/market-data-api-acknowledgement.md
- [P1] IBKR Market Data Pricing (non-pro/pro tables, waivers, delayed-data table, free data): https://www.interactivebrokers.com/en/pricing/market-data-pricing.php
- [P2] IBKR Research & News Services (WSH USD 49/149, Benzinga API USD 35/250, Morningstar, TipRanks, Dow Jones): https://www.interactivebrokers.com/en/pricing/research-news-services.php
- [L1] LYNX Service Center – Market Data (USD 200 minimum, delayed by default, popular bundles, 60-day inactivity cancellation): https://www.lynxbroker.com/service/account-settings/user-settings/market-data/
- WSH's own IBKR page (same USD 49/149 prices): https://wallstreethorizon.com/interactive-brokers

**Third-party data**
- [X1] SEC – EDGAR Application Programming Interfaces: https://www.sec.gov/search-filings/edgar-application-programming-interfaces
- [X2] SEC – Developer Resources (fair access, 10 req/s): https://www.sec.gov/about/developer-resources
- [X3] SEC – Accessing EDGAR Data (declare User-Agent): https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data
- [X4] filings.xbrl.org – About: https://filings.xbrl.org/about.html
- [F1] Finnhub pricing (prices from the page's embedded `serverData.price`; plan table from its JS bundle): https://finnhub.io/pricing
- [F2] Finnhub API docs (per-endpoint `premium` and `freeTier` flags; 30 calls/s cap): https://finnhub.io/docs/api
- [F3] Finnhub Terms of Service: https://finnhub.io/terms-of-service
- [M1] FMP pricing plans: https://site.financialmodelingprep.com/pricing-plans
- [M2] FMP Terms of Service: https://site.financialmodelingprep.com/terms-of-service
- [A1] Alpha Vantage premium: https://www.alphavantage.co/premium/
- [A2] Alpha Vantage documentation: https://www.alphavantage.co/documentation/
- [K1] Massive pricing (embedded plan data: Basic/Starter/Developer/Advanced; partner datasets): https://massive.com/pricing
- [N1] Tiingo pricing: https://www.tiingo.com/about/pricing
- [E1] EODHD pricing: https://eodhd.com/pricing
- [E2] EODHD Fundamentals API docs: https://eodhd.com/financial-apis/stock-etfs-fundamental-data-feeds
- [E3] EODHD Terms and Conditions: https://eodhd.com/financial-apis/terms-conditions
- [W1] Twelve Data individual pricing: https://twelvedata.com/pricing

**Indicator libraries**
- [J1] https://github.com/anandanand84/technicalindicators
- [J2] https://github.com/bennycode/trading-signals
- [J3] https://github.com/cinar/indicatorts
- [J4] https://github.com/TulipCharts/tulipnode

---

## 10. Summary table

| Input | Best source | Cost | Notes |
|---|---|---|---|
| Market context | Web API snapshot + scanner | Free (delayed) or IBKR L1 | Show `6509` real-time/delayed flag |
| Screener / scanner | Web API `/iserver/scanner/*` | Free; filters may need L1 | Params 1/15 min, 50 results/run |
| Quotes | Web API snapshot | US ≈ USD 14.50 (waivable); Europe bundle EUR 12.50 (waivable) or Euronext EUR 3 | Non-pro status and API acknowledgement required |
| Technical analysis | Web API history + `trading-signals`/`indicatorts` locally; EMA fields in snapshot | Free | 1,000 bars/request, 50 req/min |
| Fundamentals (US) | SEC EDGAR XBRL | Free | 10 req/s, User-Agent chosen by the user |
| Fundamentals (EU) | EODHD Fundamentals or FMP Ultimate | EUR 59.99 / USD 99–139 | Not available from IBKR APIs any more |
| Earnings calendar | Finnhub free (US); EODHD (EU); WSH via IBKR | Free / EUR 59.99 / USD 49 | WSH full calendar is TWS-API-only |
| Analyst ratings | Finnhub recommendation trends | Free | Upgrades/downgrades are paid |
| Price targets / estimates | Finnhub Estimates; EODHD `WallStreetTargetPrice` + trend; FMP | USD 75/market; EUR 59.99; USD 29+ | Show as third-party opinion |
| News (+ sentiment) | Finnhub company news (NA); EODHD news + sentiment | Free / free tier | IBKR news is TWS-API-only |
| What-if Check | Web API `…/orders/whatif` | Free | Needs a snapshot first; one ticket per call |

---

## 11. Open questions for the user

1. Which **market-data subscriptions** does the Account have today? Is the Market Data API Acknowledgement signed, and is the user set to **Non-Professional**?
2. Which **markets** will the wizard trade: US only, or also Euronext Brussels/Amsterdam, Xetra, LSE? That decides whether a free US-only research API is enough.
3. Is a **monthly data budget** acceptable, and roughly how much? EUR 0 (Finnhub free + EDGAR), ~EUR 15–30 (IBKR quotes, waivable at USD 30–35 commissions/month), ~EUR 60–100 (EODHD or FMP for EU research).
4. Does LYNX offer **WSH** and **Benzinga** research subscriptions to its clients? LYNX support could confirm. The user would contact them.
5. Should **news and the WSH calendar** wait for the stage-3 TWS API service, or is it worth adding `ib_async` earlier just for those?
6. Which **instrument types** does the wizard start with: Stocks/ETFs only, or Defined Risk option Combos too? Combos change which data matters (IV, Option Chain), and history for combos is built from legs.
7. For SEC EDGAR, what **User-Agent contact** should the app send? The user sets this, and the app won't fill in an email itself.
