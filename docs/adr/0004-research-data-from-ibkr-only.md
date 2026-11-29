---
status: accepted
---

# Research data comes from IBKR's APIs only

The Research Checklist uses only Interactive Brokers' own APIs. Third-party data services, such as Finnhub, SEC EDGAR, EODHD or FMP, are not used. The user chose this on 2026-11-29: one provider, no extra accounts or API keys, and no third-party licence terms to track. Nothing paid is added either: the app uses only data the Account already includes, so no market data, news or Wall Street Horizon subscriptions are bought for it.

## Consequences

- The Client Portal Web API has no news, fundamentals or analyst endpoint. IBKR deprecated the fundamentals snapshot fields (P/E, EPS, market cap, beta) on 2026-01-06 (see docs/research/order-wizard-data-sources.md). Those checklist steps therefore have no Web API source.
- IBKR's news (including the free Briefing.com analyst actions) is available only through the TWS API, which arrives with stage 3.
- The next earnings date comes from snapshot field 7686, which answered without a Wall Street Horizon subscription on 2026-11-29.

## Considered Options

- Finnhub's free tier plus SEC EDGAR for US news, Analyst Views and fundamentals: rejected by the user.
