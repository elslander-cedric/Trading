---
status: accepted
---

# Research data comes from IBKR's APIs only

> **Amended 2026-12-28: free headline providers are allowed too.** The user chose this because IBKR's free feeds had few headlines for US stocks and none for the European listings tried (see docs/research/free-financial-news-providers.md). It covers headlines only; prices, fundamentals and the rest still come from IBKR, and nothing paid is added.
>
> - Finnhub's free plan comes first: company news for US listings, and general market news. Official company announcements follow: FSMA STORI for Brussels listings, by the ISIN from IBKR, and the AFM register for Amsterdam listings, by exact company name (it has no ISIN), both over 90 days. Fed and ECB RSS may follow; EODHD only after a trial by hand.
> - The app keeps title, publisher, time and link, never article text or sentiment.
> - Keys live in `.env.local`. Providers get the ticker, never anything about the Account.
> - Finnhub requires its data to be deleted when the subscription ends, while Evidence is kept. Every such item's source therefore starts with the provider's name, so it can be found and deleted.

The Research Checklist uses only Interactive Brokers' own APIs. Third-party data services, such as Finnhub, SEC EDGAR, EODHD or FMP, are not used. The user chose this on 2026-11-29: one provider, no extra accounts or API keys, and no third-party licence terms to track. Nothing paid is added either: the app uses only data the Account already includes, so no market data, news or Wall Street Horizon subscriptions are bought for it.

## Consequences

- The Client Portal Web API has no news, fundamentals or analyst endpoint. IBKR deprecated the fundamentals snapshot fields (P/E, EPS, market cap, beta) on 2026-01-06 (see docs/research/order-wizard-data-sources.md). Those checklist steps therefore have no Web API source.
- IBKR's news (including the free Briefing.com analyst actions) is available only through the TWS API, which arrives with stage 3.
- The next earnings date comes from snapshot field 7686, which answered without a Wall Street Horizon subscription on 2026-11-29.

## Considered Options

- Finnhub's free tier plus SEC EDGAR for US news, Analyst Views and fundamentals: rejected by the user.
