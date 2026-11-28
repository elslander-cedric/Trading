# Portfolio features on popular retail trading platforms

Research note. Access date for all sources: **2026-11-28**.
Scope: features for viewing and analysing holdings (not order entry).
Baseline: what this app's stage 1 already shows (positions with market value, daily/unrealized P&L, avg price, EUR conversion, cash per currency, option expiry/DTE/delta/position delta/theta/IV, open orders, account totals).

---

## 1. Summary of top findings

1. **Almost every platform shows realized P&L next to unrealized P&L** (10 of 12 confirmed). Stage 1 has only unrealized and daily P&L. Realized P&L is the most common thing the app is missing.
2. **A return % that strips out deposits and withdrawals, plus an account-value history chart, are near-universal** (9 of 12 each, plus one partial). Platforms split on the method. IBKR/LYNX PortfolioAnalyst and Saxo use time-weighted return (TWR; IBKR/LYNX let you switch to money-weighted). Fidelity, Trading 212 and Bolero use money-weighted return (MWR/MWRR). Robinhood's method is "influenced by" Modified Dietz, and eToro chains monthly returns adjusted for deposits.
3. **Dividend/income history, downloadable statements and price alerts are each on 9 of 12 platforms.** Exportable transaction history and tax documents come close behind (7 confirmed plus 2–3 partial each).
4. **Mid-tier features:** allocation breakdowns by asset class, sector or region (6 + 2 partial) and benchmark comparison (5 + 3 partial).
5. **Rarer, power-user features:** projected income, risk ratios (Sharpe, Sortino, max drawdown, beta), target allocation and rebalancing goals, and costs summaries. These are concentrated in IBKR PortfolioAnalyst (which LYNX exposes), eToro and Saxo.
6. **Options-specific portfolio views** (position or aggregate Greeks, beta weighting, an options P&L chart) only show up on the options-heavy platforms (IBKR/LYNX, thinkorswim, Fidelity, Saxo, Robinhood). Stage 1 already covers the core of this. The extras seen elsewhere are thinkorswim's beta-weighted delta and Robinhood's options P&L-over-time chart.
7. **The IBKR Web API can feed much of this directly:**
   - Realized P&L comes from positions and the ledger.
   - Allocation comes from `/portfolio/{id}/allocation` and `/pa/allocation`.
   - TWR/MWR returns and a NAV series cover up to about 12 months via `/pa/performance` and `/pa/allperiods`.
   - Alerts come from the `/iserver/account/{id}/alert*` endpoints.
   - Per-contract transactions, including dividends, come from `/pa/transactions`.
8. **Some features need our own stored history or the separate Flex Web Service:**
   - trade history older than 7 days
   - full dividend history
   - performance beyond the `/pa` periods
   - risk ratios
   - projected income
   - tax/statement documents

   The `/pa/*` endpoints are limited to **1 request per 15 minutes** each.

---

## 2. Platform selection and popularity sources

The goal was 8–12 widely used platforms covering the US, the EU and Belgium. Popularity figures are each company's own published numbers. Account definitions differ between companies, so the counts are not directly comparable.

| # | Platform (surfaces examined) | Popularity figure | Source |
|---|---|---|---|
| 1 | **Interactive Brokers** (Client Portal, PortfolioAnalyst) | 5.678 million client accounts, Oct 2026 | IBKR monthly metrics press release [S1] |
| 2 | **LYNX** (LYNX+, LYNX Account Management / PortfolioAnalyst; IBKR introducing broker) | "more than 70,000 active investors in Europe" (company claim). Included because it is the user's broker, not for its size. | lynx.nl / lynxbroker.de company pages, via search [S2] |
| 3 | **Charles Schwab** (schwab.com, thinkorswim) | 40.4 million active brokerage accounts, 31 Oct 2026 | Schwab monthly activity report [S3] |
| 4 | **Fidelity** (fidelity.com, Active Trader Pro / Trader+) | 51.5 million individual investors (as of 30 Jun 2024; no newer headline count found) | fidelity.com "About Fidelity" [S4] |
| 5 | **Robinhood** (app, Legend) | 28.7 million funded customers, Q3 2026 | Robinhood Q3 2026 results [S5] |
| 6 | **DEGIRO** (flatexDEGIRO) | 3.7 million customer accounts, group-wide incl. flatex, Q3 2026 | flatexDEGIRO Q3 2026 press release [S6] |
| 7 | **Trading 212** | "over 5 million clients", global | trading212.com press page [S7] |
| 8 | **Saxo** (SaxoTraderGO / SaxoTrader) | 1,523,000 clients at YE 2025; about 1.7 million at H1 2026 | Saxo press releases [S8] |
| 9 | **eToro** | 4.39 million funded accounts, Q3 2026 | eToro Q3 2026 results [S9] |
| 10 | **Revolut** (Invest / Wealth) | 68.3 million retail customers at YE 2025 (all products; no separate investing-user count found) | Revolut Annual Report 2025 [S10] |
| 11 | **Scalable Capital** | "more than one million clients", over €60 bn assets (Sep 2026) | Scalable factsheet, Sep 2026 [S11] |
| 12 | **Bolero** (KBC) | No client count found. Included as the main Belgian bank-owned broker. | — (see §7) |

Keytrade Bank was considered. Its support pages for portfolio features could not be reached through search within this pass, so it is left out of the matrix (see §7).

---

## 3. Ranked feature list

Count = platforms with confirmed support (Y) out of 12, with partial support (P) in brackets. "?" means not confirmed from a primary source in this pass. It does **not** mean the platform lacks the feature.

| Rank | Feature | Y (+P) | In stage 1? |
|---|---|---|---|
| 1 | Positions with unrealized P&L and average cost / break-even | 10 | Yes |
| 1 | **Realized P&L** (closed positions) | 10 | **No** |
| 3 | **Return % adjusted for deposits/withdrawals (TWR or MWR)** | 9 (+1) | **No** |
| 3 | **Account-value / performance history chart** | 9 (+1) | **No** |
| 3 | **Dividend / income history** | 9 (+1) | **No** |
| 3 | **Periodic statements / reports (PDF)** | 9 (+1) | **No** |
| 7 | **Price alerts** | 9 | **No** |
| 8 | **Transaction history with export (CSV/Excel)** | 7 (+2) | **No** |
| 8 | **Tax documents / tax report** | 7 (+3) | **No** |
| 10 | Daily (today's) P&L | 7 | Yes |
| 11 | **Allocation breakdown** (asset class / sector / region / country) | 6 (+2) | **No** |
| 12 | **Benchmark comparison** | 5 (+3) | **No** |
| 12 | Documented cost-basis method (FIFO / average / break-even) | 5 (+1) | Partly (avg price shown) |
| 14 | Options-specific portfolio view (position/aggregate Greeks, options P&L) | 4 (+2) | Yes (core) |
| 15 | **Projected / expected income** | 4 (+1) | **No** |
| 16 | **Risk measures** (max drawdown, Sharpe/Sortino, beta, risk score) | 3 (+2) | **No** |
| 16 | Multi-currency: per-currency cash / FX exposure / FX effect in P&L | 3 (+2) | Yes (cash per currency, EUR conversion) |
| 16 | **Costs & charges summary** | 3 (+2) | **No** |
| 19 | Target allocation / rebalancing goals | 3 | No |
| 20 | Aggregating external accounts | 2 | No (out of scope) |

---

## 4. Feature × platform matrix

Legend: **Y** = supported (primary source); **P** = partial or limited (see note); **?** = not confirmed.
Columns: IBKR = Interactive Brokers incl. PortfolioAnalyst; Sch = Schwab incl. thinkorswim; Fid = Fidelity; RH = Robinhood; DG = DEGIRO; T212 = Trading 212; eT = eToro; Rev = Revolut; Scal = Scalable Capital; Bol = Bolero.

| Feature | IBKR | LYNX | Sch | Fid | RH | DG | T212 | Saxo | eT | Rev | Scal | Bol |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Positions + unrealized P&L + avg cost | Y[A3] | Y[L2] | Y[C3] | Y[F4] | Y[R2] | Y[D1] | Y[T2] | Y[X3] | ? | ? | Y[K1] | Y[B1] |
| Daily P&L | Y[A4] | Y[L2] | Y[C3] | ? | Y[R1] | Y[D1] | ? | Y[X1] | ? | ? | Y[K1] | ? |
| Realized P&L | Y[A3] | Y[L3] | Y[C4] | Y[F4] | Y[R3] | Y[D1] | ? | Y[X1] | Y[E3] | Y[V1] | ? | Y[B1] |
| Cash-flow-adjusted return % | Y[A1] | Y[L1] | Y[C1] | Y[F1] | Y[R1] | ?¹ | Y[T1] | Y[X2] | Y[E1] | ? | P²[K1] | Y[B1] |
| Value / performance history chart | Y[A1] | Y[L1] | Y[C1] | ? | Y[R1] | P[D2] | Y[T1] | Y[X3] | Y[E1] | ? | Y[K1] | Y[B1] |
| Benchmark comparison | Y[A2] | Y[L1] | Y[C1] | P³[F2] | P⁴[R4] | ? | ? | Y[X2] | Y[E1] | ? | ? | P⁵[B2] |
| Allocation breakdown | Y[A1] | Y[L1] | Y[C1] | Y[F2] | P⁶[R5] | ? | ? | P⁷[X3] | Y[E1] | ? | Y[K2] | ? |
| Multi-currency / FX exposure | Y[A5] | Y[L2] | ? | ? | ? | P⁸[D1] | P⁸[T2] | Y[X4] | ? | ? | ? | ? |
| Dividend / income history | Y[A2] | Y[L3] | Y[C1] | ? | Y[R5] | Y[D3] | Y[T3] | Y[X3] | ? | Y[V1] | Y[K2] | P⁹[B3] |
| Projected / expected income | Y[A1] | Y[L1] | Y[C1] | ? | ? | ? | ? | ? | Y[E1] | ? | P¹⁰[K2] | ? |
| Risk measures | Y[A1] | Y[L1] | P¹¹[C3] | ? | ? | ? | ? | ? | Y[E1] | ? | P¹²[K2] | ? |
| Options portfolio view (Greeks, options P&L) | Y[A1] | P¹³ | Y[C3] | Y[F3] | P¹⁴[R2] | ? | ? | Y[X4] | ? | ? | ? | ? |
| Price alerts | Y[A6] | ? | Y[C1] | Y[F3] | Y[R6] | ? | Y[T4] | Y[X4] | ? | Y[V2] | Y[K3] | Y[B4] |
| Transaction history + export | Y[A7] | Y[L3] | P¹⁵[C4] | Y[F4] | Y[R7] | Y[D3] | Y[T3] | ? | Y[E3] | P¹⁶[V1] | ? | ? |
| Statements / reports (PDF) | Y[A7] | Y[L3] | ? | Y[F4] | Y[R7] | Y[D3] | Y[T3] | Y[X3] | Y[E3] | Y[V1] | ? | P⁹[B2] |
| Tax documents / report | Y[A2] | P¹⁷[L3] | Y[C4] | Y[F4] | Y[R7] | Y[D3] | Y[T3] | ? | Y[E3] | P¹⁸[V1] | ? | P¹⁹[B3] |
| Cost-basis method documented | ? | Y[L2] | P[C4] | Y[F4] | ? | Y[D1] | Y[T2] | ? | ? | ? | ? | Y[B1] |
| Target allocation / goals | Y[A2] | Y[L1] | Y[C1] | ? | ? | ? | ? | ? | ? | ? | ? | ? |
| Costs & charges summary | ? | P[L2] | ? | ? | ? | P²⁰[D1] | Y[T3] | Y[X3] | ? | Y[V1] | ? | ? |
| External account aggregation | Y[A1] | ? | ? | Y[F2] | ? | ? | ? | ? | ? | ? | ? | ? |

Notes:
1. DEGIRO shows Total P/L in money since account opening. No help page found defining a cash-flow-adjusted percentage for the whole portfolio [D1][D2].
2. Scalable's "Total return" is in money (market return + distributions before tax). Market return can be chosen per period. No TWR/MWR is stated [K1].
3. Fidelity's Portfolio Analyzer compares sector weightings with the Dow Jones U.S. Total Stock Market Index. That is a benchmark for allocation, not for returns [F2].
4. Robinhood's "Returns comparison" against a blended index is documented for Robinhood Strategies (managed portfolios) [R4].
5. Bolero compares against the BEL 20 according to a 2021 platform manual (found via search; the PDF text could not be extracted, so this is not re-verified) [B2].
6. Robinhood shows "Portfolio diversity" (one holding's weight) on asset pages, not a sector or asset-class breakdown [R5].
7. The Saxo portfolio report groups holdings by product type. The GO platform page mentions percentage exposure per holding [X3][X4].
8. FX effect is folded into P&L. DEGIRO's Total P/L includes "currency fluctuations" [D1]. Trading 212's Return = Gain/Loss + FX impact [T2].
9. Bolero's dividend overview and "Rapporten" PDF are described in 2021–2023 Bolero documents found via search. Not re-verified.
10. Scalable has a per-security dividend calendar but no portfolio-level income projection found [K2].
11. thinkorswim has beta weighting of deltas against a chosen symbol, which is a risk view, but no Sharpe/drawdown found [C3].
12. Scalable's Insights "health check" rates diversification across regions, sectors and asset classes [K2].
13. LYNX gives access to IBKR's PortfolioAnalyst, whose product page lists Greeks [A1]. LYNX's own page doesn't list a Greeks widget [L1].
14. Robinhood has an options performance chart (P&L over time on open and closed options) [R2]. Position Greeks were not confirmed.
15. Schwab's CSV export of positions and realized gain/loss is documented for the StreetSmart desktop help, not for schwab.com [C4].
16. Revolut's account statement lists transactions. The export format was not confirmed [V1].
17. LYNX's Activity Statement splits realized and unrealized P&L and covers dividends and withholding tax. Belgian TOB (beurstaks) is withheld at source. No dedicated Belgian tax certificate found [L3].
18. Revolut publishes a P&L statement and an annual costs and charges report. The tax forms vary by region [V1].
19. Bolero provides certificates for reduced foreign withholding tax [B3].
20. DEGIRO's Total P/L includes trading fees [D1].

---

## 5. How platforms define key metrics

Wording is as close to the source as possible. Where a platform doesn't say, that is stated.

### Return methodology (cash-flow adjusted)
- **IBKR PortfolioAnalyst / LYNX:**
  - PortfolioAnalyst offers "GIPS-verified money and time-weighted returns" [A1].
  - In LYNX Account Management you switch with the **MWR / TWR** buttons [L1].
  - The Web API returns a `pm` field ("Portfolio Measure. Used to indicate TWR or MWR values returned"), and the example response shows `"pm": "TWR"` [A8].
  - LYNX+'s own "Cumulatief resultaat" accounts for cash flows and is "berekend volgens een standaardmethodologie voor rendementsberekening" [L1]. The LYNX Activity Statement page describes TWR as excluding deposits and withdrawals, built by geometrically linking sub-periods [L3].
  - IBKR's MWR/TWR white paper [A9] could not be opened (HTTP 403 / PDF not parseable), so formula details are unconfirmed.
- **Saxo:** TWR. "The calculation for Daily Percentage Return, is based on the principles of the time-weighted rate of return." Inflows are treated as arriving at the start of the day and outflows at the end [X2]. The portfolio report shows "cumulative time-weighted returns" by month, quarter, half-year and year [X3].
- **Fidelity:** "Personal Rate of Return" uses a money-weighted formula. It takes into account changes in asset values, dividends, interest, fees, and the size and timing of additions and withdrawals [F1].
- **Trading 212:** MWRR "measures your investment performance by accounting for when and how much money you add or withdraw". MWRR total return includes dividends, interest, FX fees, taxes, free shares and cashback. The alternative "Unrealised Result" view covers open positions only [T1].
- **Bolero:** MWRR on the Performance tab, which includes cash flows, dividends and realized gains. Position-level return is current price vs average purchase price, excluding dividends. Valuation is at D-1 closing prices [B1].
- **Robinhood:** External money movements are excluded from portfolio return. The method is "influenced by the Modified Dietz Method" [R1]. Strategies (managed) uses time-weighted returns for the benchmark comparison [R4].
- **eToro:** Monthly return = change in portfolio value adjusted for deposits and withdrawals. Yearly return compounds the monthly returns [E1].
- **Schwab:** Two views, "value vs. net contributions and rate of return". The method is **not stated** [C1].
- **Scalable:** "The total return shows the sum of market returns and distributions before tax payments for the selected period". No TWR/MWR stated [K1].
- **DEGIRO:** Only a monetary Total P/L "since the DEGIRO account was opened", including realized and unrealized, dividends, currency fluctuations and fees [D1].

### Daily P&L
- **IBKR Web API:** `dpl` = "Daily PnL for the specified account profile" [A4]. The docs don't state the baseline.
- **thinkorswim:** P/L Day = change in mark vs the previous trading day's close [C3].
- **Robinhood:** Baseline is the previous 4 PM ET close for securities and 12 AM local time for crypto [R1].
- **DEGIRO:** Profit/loss for the current trading day vs the last closing price, reset at midnight [D1].
- **Saxo:** Daily Instrument P/L = position value change from the start to the end of the trading day [X1].

### Unrealized / realized P&L and cost basis
- **LYNX/IBKR:**
  - Average price = (execution price + commission + taxes) / quantity, used for unrealized P&L.
  - Realized P&L uses FIFO, with a worked example [L2].
  - Web API positions carry `avgCost`, `avgPrice`, `realizedPnl`, `unrealizedPnl` [A3].
- **DEGIRO:**
  - Unrealized P/L uses the break-even price (a weighted average). Brokerage fees and FTT are not included in the break-even price.
  - Realized P/L includes fees, FTT, dividends and financing costs [D1].
- **Trading 212:** Return = Gain/Loss + FX impact. Gain/Loss = (current price − average price) × shares at the current FX rate [T2].
- **thinkorswim:** P/L Open = mark vs execution price or cost basis (a setting) [C3].
- **Fidelity:** Cost basis is FIFO for most securities and average cost (ACSC) for open-end mutual funds [F4].
- **Robinhood Legend:** Realized P&L = difference between the open cost/credit and the close amount. It "doesn't include any fees or commissions" [R3].

---

## 6. IBKR Client Portal Web API feasibility

Base: Client Portal Gateway `https://localhost:5000/v1/api` [A8]. Individual Web API access requires an IBKR Pro-type live account [A10]. Stage 1 already works on the LYNX account. Whether the `/pa/*` endpoints work for a LYNX-introduced account is **unconfirmed** (see §7).

Pacing: global limit of 10 req/s. `/iserver/account/pnl/partitioned` and `/portfolio/accounts` 1 req/5 s. **`/pa/performance`, `/pa/summary` and `/pa/transactions` are 1 req/15 min each** [A11].

| Feature | API can feed directly? | Endpoint(s) / notes | Needs own stored history? |
|---|---|---|---|
| Realized P&L (per position, per currency) | **Yes** | `GET /portfolio/{acct}/positions/{page}` → `realizedPnl` [A3]; `GET /portfolio/{acct}/ledger` → `realizedpnl` per currency [A5]. Docs don't state the period these cover (likely the current day). | For realized P&L over months or years: yes, or use Flex |
| Per-contract realized P&L & transactions incl. dividends | **Yes, limited** | `POST /pa/transactions`: "dividend payments, buy and sell transactions, transfers" and `rpnl` per date. Only **one conid per call**, default **90 days** (`days` param) [A12] | For an account-wide history: yes (iterate conids, or Flex) |
| Return % (TWR/MWR) & NAV series | **Yes, up to ~12 months** | `POST /pa/performance` (periods `1D, 7D, MTD, 1M, 3M, 6M, 12M, YTD`, default 12M, per the API reference [A8]; the v1 page lists `1D, 7D, MTD, 1M, YTD, 1Y` [A13]). Returns `nav` (series + `startNAV`), `cps` (cumulative returns), `tpps` (period returns), `pm` (TWR/MWR). `POST /pa/allperiods` returns all periods at once [A14] | Beyond 12M or for since-inception: yes, store daily NAV/returns |
| Account-value history chart | **Yes, up to ~12 months** | `nav.data[].navs` + `dates` from `/pa/performance` [A8] | Beyond 12M: yes |
| Allocation (asset class / sector / industry group) | **Yes** | `GET /portfolio/{acct}/allocation` → `assetClass`, `sector`, `group`, each `long`/`short` [A15]; `POST /pa/allocation` → `FINANCIAL_INSTRUMENT`, `ASSET_CLASS`, `SECTOR`, `REGION`, `COUNTRY` or `ALL`, optional past `date` [A16] | No |
| Benchmark comparison | **Unclear** | `/pa/performance` says "NAV data is not applicable to benchmarks", which suggests benchmark series can appear in responses, but no request parameter for a benchmark is documented [A8][A13] | Probably compute from index price history (market-data history endpoint not checked in this pass) |
| Dividend history | **Partly** | Ledger has `dividends` per currency ("value of dividends held") [A5]; `/pa/transactions` per conid [A12]. Full history via **Flex Web Service** Activity Flex Query (token-based, separate from the gateway). Saved Flex Queries cover the four previous calendar years plus the current year [A7][A17] | Yes, if not using Flex |
| Projected income | **No endpoint found** | PortfolioAnalyst UI has it [A1]; no `/pa` endpoint for it in the index [A18] | Compute ourselves (needs dividend data) |
| Risk measures (max drawdown, Sharpe, Sortino, beta…) | **No endpoint found** | PortfolioAnalyst UI only [A1] | Compute from stored NAV/return series (the 12M `/pa` series is enough to start) |
| Price / position alerts | **Yes** | Alerts endpoints: create/modify, list, get, activate/deactivate, delete, MTA alert [A6] | No |
| Trade history | **Yes, 7 days only** | `GET /iserver/account/trades`: "current day and six previous days" [A19] | Yes (persist daily, or Flex) |
| Live account P&L | **Yes** | `GET /iserver/account/pnl/partitioned` → `dpl`, `nl`, `upl`, `el`, `mv` [A4]; WebSocket `spl` topic [A20] | No |
| Per-currency cash, FX rates | **Yes** (already used) | Ledger per currency incl. `exchangerate`, `cashbalance`, `settledcash` [A5] | No |
| Statements / tax forms (PDF) | **Not via the trading Web API for us** | The Account Management API's statements and tax-forms endpoints exist [A21], but that API "is available for Registered Advisors and Introducing Brokers" [A22]. For an end client the practical route is the **Flex Web Service** (XML/CSV report data) [A7] | n/a: use Flex or the portal |

Practical implication for the app:
- Realized P&L, allocation, alerts, and a 12-month TWR/NAV chart can all be built from API calls. The `/pa` data should be cached because of the 15-minute pacing.
- A small daily snapshot job (NAV, positions, cash per currency) plus a nightly Flex Query pull (trades, dividends, withholding tax, corporate actions) would unlock long-horizon performance, risk ratios, dividend history and projected income.

---

## 7. Unconfirmed items and gaps

- **`/pa/*` availability for LYNX accounts:** ✅ verified against the real account on 2026-11-28. `POST /pa/performance` returns data (keys `cps`, `currencyType`, `id`, `included`, `nav`, `nd`, `pm`, `tpps`). Despite the support reply quoted by search ("PortfolioAnalyst Reporting … not currently available through our API offerings"), the endpoints work on a LYNX-introduced account.
- **`/pa/performance` periods:** ✅ tested 2026-11-28. `"period": "1Y"` is accepted; `"12M"` returned an error. The v1 page [A8] is right and the API reference [A13] is not, at least for 12M. 3M and 6M are untested.
- `GET /portfolio/{id}/allocation` ✅ works on the account. It returns `assetClass`, `sector` and `group` breakdowns, split into long and short.
- **Period covered by `realizedPnl`** in positions and ledger is not stated in the docs.
- **IBKR TWR/MWR formula detail:** the white paper [A9] returned 403 to the fetcher and couldn't be parsed locally.
- **Schwab Portfolio Performance return method** (TWR vs MWR) is not stated on the pages found.
- **Fidelity:** the help pages (`fidelity.com/webcontent/...`) returned "Access Denied". Fidelity claims rely on search excerpts of those pages and on fidelity.com PDFs and help URLs. Daily P&L, dividend history and statement exports were not confirmed.
- **eToro:** position-level P&L and daily P&L were not confirmed from a fetched primary page (obviously present in the product, but not cited).
- **Revolut:** the help pages returned 403. Claims about statements and alerts rely on search excerpts of help.revolut.com. Whether a portfolio return %, allocation view or chart exists was not confirmed, and no investing-specific user count was found.
- **DEGIRO:** whether the performance graph is cash-flow adjusted, whether there are allocation views, and whether there are price alerts were not found in the helpdesk.
- **Trading 212:** daily P&L, allocation/analytics, benchmarks and realized P&L view were not confirmed.
- **Scalable:** tax documents, export and realized P&L were not confirmed.
- **Bolero:** no client count found. Allocation views not confirmed. The 2021 manual PDF (BEL 20 benchmark, "Rapporten") couldn't be text-extracted.
- **Keytrade Bank:** support pages for portfolio and tax features not reached. Excluded from the matrix.
- **Popularity numbers** are self-reported and use different definitions: accounts vs customers vs funded accounts. Fidelity's latest headline count found dates from June 2024.
- A "?" in the matrix means **not confirmed in this pass**, not "absent". The rankings are therefore lower bounds for the mid- and low-ranked features.

---

## 8. Sources

All accessed 2026-11-28.

**Popularity**
- [S1] IBKR, "Interactive Brokers Group Reports Brokerage Metrics…" (latest metrics release): https://www.interactivebrokers.com/mkt/getFileNew.php?file=latestMetricPR
- [S2] LYNX company pages (70,000+ active investors): https://www.lynxbroker.com/clients/ ; https://lynxbroker.de/ueber-uns
- [S3] Schwab, "Schwab Reports Monthly Activity Highlights" (Oct 2026): https://pressroom.aboutschwab.com/press-releases/press-release/2026/Schwab-Reports-Monthly-Activity-Highlights-522f3351b/default.aspx
- [S4] Fidelity, About Fidelity: https://www.fidelity.com/about-fidelity/our-company
- [S5] Robinhood, "Robinhood Reports Third Quarter 2026 Results": https://investors.robinhood.com/news-releases/news-release-details/robinhood-reports-third-quarter-2026-results
- [S6] flatexDEGIRO Q3 2026 press release: https://www.webdisclosure.com/press-release/flatexdegiro-significantly-increases-profitability-and-strengthens-foundation-for-further-growth-OaCSEDVfGvB
- [S7] Trading 212 press page: https://www.trading212.com/press
- [S8] Saxo, "Saxo Bank reports record-breaking number of clients and client assets" (14 Apr 2026): https://www.home.saxo/content/commentaries/pr/press-release/saxo-bank-reports-record-breaking-number-of-clients-and-client-assets-14042026 ; H1 2026: https://www.home.saxo/en-sg/content/commentaries/pr/press-release/saxo-bank-delivers-strongest-first-half-year-financial-results-in-its-history-03092026
- [S9] eToro, "eToro Reports Third Quarter 2026 Results": https://globenewswire.com/news-release/2026/11/10/3399315/0/en/etoro-reports-third-quarter-2026-results.html
- [S10] Revolut Annual Report 2025: https://assets.revolut.com/pdf/annualreport2025.pdf
- [S11] Scalable Capital factsheet, Sep 2026: https://it.scalable.capital/assets/kcbf79ije7q7/5DcybNVv1G6mKsh3zvO0cB/8bf3da4af83d0f2b069c081c0a6d3aeb/202609_Scalable_Capital_Factsheet_IT_en.pdf

**Interactive Brokers**
- [A1] PortfolioAnalyst overview: https://www.interactivebrokers.com/en/portfolioanalyst/overview.php
- [A2] PortfolioAnalyst features (custom benchmarks of 300+ indices, allocation goals, tax planner, projected income, dividends/fees breakdown, Value at Risk): https://www.interactivebrokers.com/en/portfolioanalyst/features.php
- [A3] Web API – Positions: https://www.interactivebrokers.com/docs/web-api/v1/endpoints/portfolio/positions.md
- [A4] Web API – Account Profit and Loss (`/iserver/account/pnl/partitioned`): https://www.interactivebrokers.com/docs/web-api/v1/endpoints/accounts/account-profit-and-loss.md
- [A5] Web API – Portfolio Ledger: https://www.interactivebrokers.com/docs/web-api/v1/endpoints/portfolio/portfolio-ledger.md
- [A6] Web API – Alerts: https://www.interactivebrokers.com/docs/web-api/v1/endpoints/alerts/introduction.md (and sibling pages listed in https://www.interactivebrokers.com/docs/web-api/llms.txt)
- [A7] Flex Web Service – Introduction: https://www.interactivebrokers.com/docs/web-api/flex-web-service/introduction.md
- [A8] Web API reference – Account Performance (`/pa/performance`): https://www.interactivebrokers.com/docs/web-api/api-reference/trading/trading-portfolio-analyst/get-single-performance-period.md
- [A9] IBKR MWR/TWR white paper (not readable): https://dr.interactivebrokers.com/images/common/Statements/MWR-TWR_white_paper.pdf
- [A10] Web API – Trading Access for Individuals: https://www.interactivebrokers.com/docs/web-api/trading/getting-started/trading-access-for-individuals.md
- [A11] Web API – Pacing Limitations: https://www.interactivebrokers.com/docs/web-api/trading/usage-and-availability/pacing-limitations.md
- [A12] Web API – Transaction History (`/pa/transactions`): https://www.interactivebrokers.com/docs/web-api/v1/endpoints/portfolio-analyst/transaction-history.md
- [A13] Web API v1 – Account Performance: https://www.interactivebrokers.com/docs/web-api/v1/endpoints/portfolio-analyst/account-performance.md
- [A14] Web API v1 – All Periods (`/pa/allperiods`): https://www.interactivebrokers.com/docs/web-api/v1/endpoints/portfolio-analyst/all-periods.md
- [A15] Web API – Portfolio Allocation (Single): https://www.interactivebrokers.com/docs/web-api/v1/endpoints/portfolio/portfolio-allocation-single.md
- [A16] Web API reference – Portfolio Allocation (`/pa/allocation`): https://www.interactivebrokers.com/docs/web-api/api-reference/trading/trading-portfolio-analyst/create-allocation.md
- [A17] IBKR Guides – Flex Queries: https://www.ibkrguides.com/clientportal/performanceandstatements/flex.htm
- [A18] Web API reference – Portfolio Analyst index: https://www.interactivebrokers.com/docs/web-api/api-reference/trading/trading-portfolio-analyst/llms.txt
- [A19] Web API – Trades: https://www.interactivebrokers.com/docs/web-api/v1/endpoints/order-monitoring/trades.md
- [A20] Web API WebSocket – Profit & Loss: https://www.interactivebrokers.com/docs/web-api/ws/pnl.md
- [A21] Account Management – Reporting intro / Activity Statements / Tax Forms: https://www.interactivebrokers.com/docs/web-api/account-management/reporting/introduction.md ; https://www.interactivebrokers.com/docs/web-api/account-management/reporting/activity-statements.md ; https://www.interactivebrokers.com/docs/web-api/account-management/reporting/tax-forms.md
- [A22] Account Management API – Introduction: https://www.interactivebrokers.com/docs/web-api/account-management/account-management-introduction/introduction.md

**LYNX**
- [L1] LYNX service – Resultaten (LYNX+ results, PortfolioAnalyst widgets, MWR/TWR, benchmarks): https://www.lynx.be/service/trading-en-orders/trading/resultaten/
- [L2] LYNX service – Portefeuille- en rekeninggegevens (columns incl. Dagprestatie %, multi-currency, avg price, FIFO): https://www.lynx.be/service/trading-en-orders/trading/rekeningwaarden/
- [L3] LYNX service – Activity Statement: https://www.lynx.be/service/afschriften-en-belastingen/afschriften/activity-statement/

**Schwab**
- [C1] Schwab.com platform page (Portfolio check-up, Investment Income Summary, Portfolio Performance, Securities alerts): https://www.schwab.com/digital-platform/web
- [C3] thinkorswim – Position Statement (P/L Open, P/L Day, Greeks, beta weighting): https://toslc.thinkorswim.com/center/howToTos/thinkManual/Monitor/Activity-and-Positions/Position-Statement
- [C4] Schwab, "Form 1099-B: Cost Basis and Options Trading" (Accounts > Realized Gain/Loss): https://www.schwab.com/learn/story/form-1099-b-cost-basis-and-options-trading ; StreetSmart Edge Positions/export help: https://help.streetsmart.schwab.com/edge/1.18/Content/Positions.htm

**Fidelity**
- [F1] Fidelity, Important information related to performance reporting (Personal Rate of Return, money-weighted): https://www.fidelity.com/misc/oltx/important_info_port_sum.shtml
- [F2] Fidelity Portfolio Analyzer / analysis help: https://www.fidelity.com/planning/investment/content/portanalyze.shtml ; https://www.fidelity.com/webxpress/help/topics/learn_portfolio_analysis.shtml
- [F3] Fidelity Active Trader Pro – Options Analytics (position Greeks; alerts): https://www.fidelity.com/products/atbt/help/ActiveTraderTools_Option_Analytics_Help.html
- [F4] Fidelity help – Open Positions / Viewing Lots (unrealized/realized, FIFO/ACSC); Account Statement FAQ: https://www.fidelity.com/webcontent/ap002390-mlo-content/19.09/help/learn_open_positions.shtml ; https://www.fidelity.com/webcontent/ap002390-mlo-content/19.09/help/learn_viewing_lots.shtml ; https://www.fidelity.com/bin-public/060_www_fidelity_com/documents/Account-Statement-FAQs.pdf

**Robinhood**
- [R1] Using charts (today's return baseline, Modified Dietz): https://robinhood.com/us/en/support/articles/using-the-charts/
- [R2] Investing tools (holdings sort, options performance chart, total return): https://robinhood.com/us/en/support/articles/investing-tools/
- [R3] Trading with Robinhood Legend (P&L Hub, realized P&L): https://robinhood.com/us/en/support/articles/trading-with-robinhood-legend/
- [R4] Robinhood Strategies charts (returns comparison, TWR): https://robinhood.com/us/en/support/articles/strategies-charts/
- [R5] Viewing stock details (portfolio diversity); Dividends: https://robinhood.com/us/en/support/articles/viewing-stock-detail-pages/ ; https://robinhood.com/gb/en/support/articles/dividends/
- [R6] Price alerts: https://robinhood.com/us/en/support/articles/price-alerts/
- [R7] Taxes and forms / access tax documents: https://robinhood.com/us/en/support/articles/taxes-and-forms/ ; https://robinhood.com/us/en/support/articles/how-to-access-your-tax-documents/

**DEGIRO**
- [D1] What are the Total P/L and +/- values; How are unrealised, realised and total P/L calculated: https://www.degiro.com/uk/helpdesk/trading-platform/using-trading-platform/what-are-total-pl-and-values-my-account ; https://www.degiro.com/uk/helpdesk/trading-platform/how-are-unrealised-realised-and-total-profit-loss-values-calculated ; https://www.degiro.com/uk/helpdesk/trading-platform/using-trading-platform/what-break-even-price-my-portfolio-what-about-realised-and
- [D2] Mobile app portfolio tracking: https://www.degiro.com/uk/helpdesk/trading-platform/can-i-place-orders-and-track-my-portfolio-degiro-mobile-app
- [D3] Which reports are there; annual report: https://www.degiro.com/uk/helpdesk/tax/tax-treaties/which-reports-are-there-and-where-can-i-find-them ; https://www.degiro.com/uk/helpdesk/other-documents/when-annual-report-available-and-where-can-i-find-it

**Trading 212**
- [T1] Portfolio Charts (MWRR vs Unrealised Result): https://helpcentre.trading212.com/hc/en-us/articles/22435640547613-Portfolio-Charts
- [T2] How are my return and gain/loss calculated: https://helpcentre.trading212.com/hc/en-us/articles/11703149198237-How-are-my-return-and-gain-loss-calculated-Invest-Stocks-ISA
- [T3] Export trading data; documents; annual statement; costs & charges: https://helpcentre.trading212.com/hc/en-us/articles/360016898917-Can-I-export-the-trading-data-from-my-account ; https://helpcentre.trading212.com/hc/en-us/articles/11700508002845-What-documents-can-I-get-from-Trading-212 ; https://helpcentre.trading212.com/hc/en-us/articles/360008145758-How-to-get-an-annual-tax-statement-for-the-financial-year ; https://helpcentre.trading212.com/hc/en-us/articles/33526365263901-Annual-Costs-Charges-Statement
- [T4] Price alerts: https://helpcentre.trading212.com/hc/en-us/articles/360008878817-What-are-price-alerts-and-how-do-I-use-them

**Saxo**
- [X1] Performance and P/L FAQ: https://www.help.saxo/hc/en-us/articles/20221066495517-Performance-and-P-L-FAQ
- [X2] How are percentage returns calculated; Performance Overview (benchmark): https://www.help.saxo/hc/en-us/articles/360040387971-How-are-percentage-returns-calculated ; https://help.saxo/hc/en-us/articles/360053186131-How-do-I-read-the-Performance-Overview-on-SaxoTraderGO
- [X3] How do I read the portfolio report: https://www.help.saxo/hc/en-gb/articles/360041391251-How-do-I-read-the-portfolio-report
- [X4] FX exposure by currency; FX options Greeks; SaxoTraderGO page (alerts, exposure %): https://www.help.saxo/hc/en-us/articles/360027489992-How-can-I-monitor-my-FX-Exposures-by-currency ; https://www.help.saxo/hc/en-us/articles/360001270583-FX-Options-What-are-the-option-greeks-and-how-can-I-see-them-in-the-platform ; https://www.home.saxo/en-hk/platforms/saxotradergo

**eToro**
- [E1] What statistics does eToro track: https://www.etoro.com/help/s/article/What-statistics-does-eToro-track-and-where-can-I-find-them?language=en_GB
- [E3] Account Statement; tax report: https://help.etoro.com/en-us/s/article/What-is-the-eToro-Account-Statement-US ; https://help.etoro.com/s/article/How-do-I-get-the-eToro-tax-report?language=en_GB

**Revolut**
- [V1] Trading statements and reports: https://help.revolut.com/help/wealth/stocks/getting-started-with-trading/managing-your-trading-account/trading-statements/accessing-my-trading-statements-and-reports/ ; https://help.revolut.com/en-US/help/profile-and-plan/managing-my-account/trading-statements-and-reports/
- [V2] Trading watchlist and price alerts: https://help.revolut.com/en-US/help/wealth/stocks/getting-started-with-trading/managing-your-trading-account/trading-alerts/managing-my-trading-watchlist-and-price-alerts/

**Scalable Capital**
- [K1] Where can I find the total return and portfolio value: https://help.scalable.capital/en/trading-1541d52f/where-can-i-find-the-total-return-and-portfolio-value-d6877037
- [K2] Insights – Portfolio Analytics in the Scalable Broker: https://de.scalable.capital/en/product-news/portfolio-analysis
- [K3] Price alerts: https://help.scalable.capital/en/trading-1541d52f/where-can-i-view-my-active-price-alerts-02872ebc ; https://help.scalable.capital/handeln-1541d52f/wie-richte-ich-einen-preisalarm-ein-b3e76009

**Bolero**
- [B1] Why do I see a different return on positions vs the performance tab; MWRR lexicon: https://www.bolero.be/nl/support/veelgestelde-vragen/waarom-zie-ik-een-verschillend-rendement-bij-mijn-posities-en-in-het-tabblad-performance ; https://www.bolero.be/nl/support/lexicon/mwrr
- [B2] Bolero platform manual, July 2021 (not text-extractable): https://www.bolero.be/uploads/media/60fa7622f1947/handleiding-bolero-final-juli2021.pdf
- [B3] Reduced withholding tax on foreign dividends; dividend dossier 2023: https://www.bolero.be/nl/support/veelgestelde-vragen/hoe-kan-ik-bij-bolero-genieten-van-verminderde-dubbele-belasting-op-buitenlandse-dividenden ; https://www.bolero.be/uploads/media/64088bc7e9f06/dividenddossier-2023-nl.pdf
- [B4] How do I set an alert: https://www.bolero.be/nl/support/veelgestelde-vragen/hoe-stel-ik-een-alert-in
