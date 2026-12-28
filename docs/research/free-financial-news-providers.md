# Free financial news providers for headlines

Research note. Access date for all sources: **2026-12-28**.
Scope: free sources of **headlines** (title, provider, time, link) per Stock/ETF and for the market in general, for US and European (Euronext, Xetra) listings. The app is single-user, runs on localhost and has a public source repo. It shows no article bodies and no sentiment score.

**Already settled earlier, not repeated here:**
- IBKR's Client Portal Web API has no news. The TWS API gives three free feeds (BRFG, DJNL, BRFUPDN), and the app already uses them (order-wizard-data-sources.md, ADR 0005).
- In practice DJNL returned nothing for single stocks, and BRFG appears mostly around results (ADR 0005). That is the gap this note looks at.
- ADR 0004 allows IBKR data only. Section 8 sets out that conflict.

Nothing was signed up for, bought or called with an API key, including vendors' public "demo" keys. **So no keyed API was tested**: what is said about them comes from their docs and terms.

Labels: **[verified]** = seen in a live response or read directly in the owner's page on the access date. **[vendor-claimed]** = the vendor says so, not tested. **[unverified]** = could not be confirmed.

---

## 1. Top findings

1. **No free source covers both US and European stocks well, with terms that clearly fit.** A combination is needed.
2. **Finnhub is still the best fit for the US.** Company news is free with 1 year of history, but the docs say it "is only available for North American companies". General market news is not marked premium either [F1]. [vendor-claimed]
3. **EODHD is the best free candidate for European tickers, but very small.** News is in the free plan. At 5 API calls per ticker and 20 calls a day, that is **about 4 requests a day** [E1][E2]. Its terms say a personal user may "store" the data [E3]; whether it must be deleted when the plan ends was not checked. (Massive also allows storing, but wants deletion when the licence ends [K2].) How much Euronext/Xetra news it really has is [unverified].
4. **Two regulators give official European company announcements without a key:**
   - **FSMA STORI (Belgium)** can be searched **by ISIN**, and the FSMA licenses its website content under CC BY 4.0 [R1][R2]. Tested with KBC. [verified]
   - **AFM (Netherlands)** offers its whole inside-information register as CSV and XML, by company name [R3]. Tested with ASML. [verified]
   - These are filings, not journalism, and STORI can lag by days (section 5).
5. **Several popular choices do not fit:**
   - **Tiingo's** free plan now forbids any saving: you "may not write, save, archive, back up, or otherwise retain Tiingo Data in any persistent or durable storage" [T1]. Frozen Evidence would break that.
   - **Alpha Vantage** `NEWS_SENTIMENT` is still premium [A1].
   - **FMP's** free plan has no stock news [M1].
   - **NewsAPI.org's** free plan is for development only, with a 24-hour delay [N1][N2].
   - **Yahoo and Google News RSS** disallow robots on those feeds [Y1][G1].
6. **Euronext has a public RSS feed with the ISIN in every item** [X1], but it is not enough on its own: 10 items for all Euronext markets together, and Euronext's terms prohibit automated tools [X2].
7. **Saved headlines are the main licence problem.** Finnhub, Massive and Alpaca all require deletion when the subscription or licence ends [F2][K2][P2]. Evidence is meant to be kept for years.

## 2. Recommendation

Keep IBKR's feeds and add, in this order:

| Step | Add | Gives | Needs |
|---|---|---|---|
| 1 | **Finnhub free** | US headlines per stock, plus general market headlines | Free key |
| 2 | **FSMA STORI + AFM register** | Official announcements for issuers in the Belgian and Dutch registers | No key; ISIN for STORI |
| 3 | **Fed + ECB RSS** | Central-bank headlines | No key |
| 4 (trial) | **EODHD free** | Possibly European headlines per stock and ETF | Free key; on-demand only |

**The smallest useful version is step 1 plus step 2.** Try EODHD by hand with a few European tickers before building on it: 4 requests a day is enough for that test.

**What stays uncovered:** German (Xetra) issuers and UCITS ETFs have no confirmed free source. For an ETF, show the general headlines, or "None reported".

**Avoid:**
- **Tiingo free:** storage ban.
- **Yahoo Finance RSS, Google News RSS:** robots rules, terms and no published documentation found.
- **NewsAPI.org free:** not licensed outside development.
- **Alpha Vantage, FMP:** news is paid.
- **PR Newswire's main feed:** 15 of the 20 items tested were law-firm notices to shareholders, and the terms restrict "database storage and retrieval" [W1][W2].
- **GDELT as a core source:** all 4 test requests were refused.

## 3. Comparison

Limits and coverage are for the **free tier** only.

### APIs that need a key

| Source | Per ticker / general | US | Europe | Free limits | Delay / history | Storing headlines | Fit |
|---|---|---|---|---|---|---|---|
| **Finnhub** [F1][F2] | Both | Yes (North America) | **No** company news | 60/min per the earlier note, not re-read; 30/s cap | "Real-time" claimed / 1 year | Not mentioned; delete when the subscription ends | **Best for US** |
| **EODHD** [E1][E2][E3] | Both | Yes | Exchanges are listed; news depth unverified | 20 calls/day ≈ 4 news requests | "Real time" claimed / 1 year | **Explicitly allowed**, private use | **Trial for Europe** |
| **Marketaux** [Q1][Q2][Q3] | Both | Yes | "80+ global markets" claimed | 25/day × 3 articles | "Instant" / not stated | Not mentioned | Backup |
| **StockData.org** [S1][S2] | Per ticker | Yes | "70+ exchanges" claimed | 100/day × 2 articles | Not stated | Not mentioned | Backup |
| **Massive (Polygon)** [K1][K2][K3] | Per ticker | Yes | No (US tickers) | 5/min | Hourly / 2 years | **Allowed**; delete within 30 days after the licence ends | US alternative |
| **Alpaca** [P1][P2][P3] | Per ticker | Yes | Not claimed | 200/min | Since 2015 | Not mentioned; delete within 5 business days after termination | US alternative, needs an account |
| **GNews** [H1][H2] | Keywords only | By name | By name | 100/day × 10 articles | **12-hour delay** / 30 days | "Reasonable caching" allowed | Weak |
| **NewsAPI.org** [N1][N2] | Keywords only | By name | By name | 100/day | **24-hour delay** / 1 month | Not checked | **No** |
| **Tiingo** [T1][T2] | Per ticker | Yes | Unverified | 50/hour, 1,000/day | 3 months | **Forbidden** | **No** |
| **Alpha Vantage** [A1][A2] | Both | – | – | News is premium | – | – | **No** |
| **FMP** [M1] | Both | – | – | No stock news on Basic | – | – | **No** |
| **The Guardian** [U1][U2] | Keywords only | – | – | 500/day, 1/s | Not checked | **24 hours at most** | **No** |

Marketaux says no billing details are needed [Q2]. GNews asks for none to start free. For the others, whether a card is required was not confirmed.

### Sources without a key

| Source | Per ticker / general | Coverage | Identifier | Status | Tested |
|---|---|---|---|---|---|
| **FSMA STORI** [R1] | Per issuer | Issuers in the Belgian register | **ISIN** | Official site; its API is undocumented | **Works** |
| **AFM register** [R3] | Per issuer | Issuers traded in the Netherlands | Company name | Official, linked export | **Works** |
| **Fed RSS** [C1] | General | US monetary policy and bank rules | – | Official, documented | **Works** |
| **ECB RSS** [C2] | General | Euro area | – | Official, documented | **Works** |
| **Euronext RSS** [X1] | All issuers mixed | All Euronext markets | **ISIN** in the text | Official, linked on the site | Works, 10 items |
| **SEC EDGAR** [D1][D2] | Per issuer, or latest | US filers, plus 6-K foreign issuers | CIK | Official, documented | Not tested (contact needed) |
| **BBC Business RSS** [B1] | General | UK-leaning business news | – | Public feed | Works |
| **PR Newswire RSS** [W1] | General | Mostly US | Ticker sometimes in the title | Documented | Works, very noisy |
| **GDELT DOC API** [Z1] | Keywords | Worldwide | Name only | Documented | **Refused (429)** |
| **GlobeNewswire RSS** [W3] | By subject, industry, country | US and Europe | ISIN on some releases | Documented | Blocked (403) |
| **Yahoo, Google News, Nasdaq RSS** | Per ticker or keyword | – | Ticker | No docs found | Not tested, or no answer |
| **CNBC, Dow Jones, FT RSS** | General | – | – | Publisher feeds | Not tested |

## 4. Keyed APIs: details

**Finnhub**
- `/company-news` takes `symbol`, `from` and `to`. The docs flag it as free: "1 year of historical news and new updates" [F1].
- `/news` takes a category: `general`, `forex`, `crypto` or `merger`. It has no premium flag. The sample answers name CNBC as the source [F1].
- The page title says "Global Company News", but the description limits it to North American companies. A European line such as ASML in Amsterdam should be expected to return nothing. ASML on NASDAQ is worth testing, since ASML itself is not North American.
- ETFs are not mentioned. [unverified]
- Terms: every plan is "strictly for personal use unless explicitly stated otherwise". You may not "redistribute or share access to data or derived results". "All data must be deleted should your subscription to that data ends." The terms also say inactive users are deleted automatically from time to time [F2].

**EODHD**
- `/api/news` filters on `s` (a ticker such as `AAPL.US`) or `t` (a topic). Without either, it returns the latest general feed [E2].
- Cost: "Each request consumes 5 API calls and 5 API calls per ticker." The page's own example, 10 calls for two tickers, points to 5 per ticker [E2]. New users also get 500 bonus calls once [E1].
- Its exchange list includes Euronext Brussels, Amsterdam, Paris and Lisbon, and XETRA [E4]. That proves the tickers exist, **not** that they have news.
- Terms: Non-Professional users "are permitted to store, manipulate, and analyze the data for private, non-commercial purposes", but may not redistribute or display it to others [E3].

**Marketaux and StockData.org**
- Their sites, pricing pages and terms are built alike.
- Marketaux filters by symbol, exchange and country [Q2]. Its symbol format for European listings was not confirmed.
- The terms are generic website terms. They allow use for "personal, non-commercial" purposes, but also have the user promise not to "access the Site through automated or non-human means" [Q3]. Whether that covers the API is unclear, although an API is automated by nature.

**Massive (formerly Polygon)**
- Ticker news is "Included in all Stocks plans", updated hourly, with 2 years of history on Basic [K1]. Basic costs USD 0 and allows 5 calls a minute [K3].
- Terms allow you to "access, download, store and use the Information … solely for your own personal, non-business and non-commercial use". When the licence ends, delete it "within thirty (30) days" [K2].
- It has the clearest terms among the US sources, but no general-news category like Finnhub's.

**Alpaca**
- `/v1beta1/news` filters by symbol [P1]. Free plan: 200 calls a minute [P3]. Its own articles have mostly come from Benzinga.
- "Anyone globally can create an Alpaca Paper Only Account" with an email address [P4]. That such an account includes news is [unverified].
- Individuals may use the data "solely for your personal, non-commercial purposes". After termination, stored copies must go "within 5 business days" [P2].
- This is a second broker's account, for US news that Finnhub also offers.

**Ruled out**
- **Alpha Vantage:** the `NEWS_SENTIMENT` docs say "this is a premium API function". They also say the data is "Powered by data from the GDELT Project" [A1].
- **FMP:** its pages returned 403. A search excerpt of FMP's own pricing page shows "Search Stock News (Basic): Not included" [M1]. Not read directly.
- **NewsAPI.org:** the Developer plan "cannot be used in a staging or production environment (including internally)" [N1].
- **Tiingo:** see finding 5. The storage ban covers "local devices, databases, … file systems" [T1].
- **GNews:** legal for this use, but 12 hours late and searched by keyword, so company names give false matches [H1].
- **The Guardian:** "you must not keep any OP Content for longer than 24 hours" [U2].

## 5. Keyless sources: details

**FSMA STORI (Belgium)**
- The STORI page calls `https://webapi.fsma.be/api/v1/en/stori/result` with a JSON body that accepts `isinCode`, `publicationStart` and `pageSize`. No key is needed. [verified]
- Each result has company name, ISIN, type (such as "Inside information"), publication time, received time and documents. A document downloads from `/stori/download?fileDataId=…`. [verified]
- **It is not always timely.** Of KBC's 4 filings since 1 October 2026, two were received the same or next day, and two **5 to 6 days** after publication.
- **Titles are uneven.** Some are file names, such as `PR 20261027_ECB_SREP2026_ENG.pdf`. Show the filing type next to the title.
- Asking for newest first did not sort the results, so the app must sort them itself.
- The FSMA says its website information is under CC BY 4.0, provided the source is acknowledged [R2]. That this covers issuers' own PDFs is not certain; headlines and links are the safer use.
- **The API is undocumented** and could change without notice.

**AFM (Netherlands)**
- The register holds press releases with inside information since October 2005 [R3].
- The export is the whole register each time: 2.4 MB as CSV, 11.4 MB as XML. Fetch it once or twice a day and cache it.
- The CSV gives date, company name and title only: no ISIN and no link per item. The XML has a form id, which is also the id of the item's public page (`…/details?id=<formid>`), so the app can link to it. The export is sorted newest first, so reading can stop early. It also loses characters: `€11.7 billion` arrives as `?11.7 billion`. The XML keeps them. [verified]
- No reuse terms were found. [unverified]

**Euronext**
- `https://live.euronext.com/en/rss/company-pr-release` is linked from Euronext's own company-news page [X1].
- It held 10 items. All had an ISIN; 8 came from Oslo and 2 from Paris. They covered 20 minutes, so one poll a day would miss nearly everything. [verified]
- No filter by issuer was found, and `?page=1` gave an error.
- Terms allow a copy "for your personal, non-commercial use only", but also say the use of "software, spiders, robots, … tools or other devices" to "navigate, search or determine" the site "is strictly prohibited" without written permission [X2]. Publishing an RSS feed suggests readers are welcome, but the text is not clear. Ask Euronext before relying on it.

**EQS / DGAP (Germany)**
- No free, documented feed for all issuers was found. A search showed company feeds on `ir-api.eqs.com`, addressed by an internal id, not by ISIN.
- `eqs-news.com` blocks Claude's crawler in robots.txt, so it was not opened.

**SEC EDGAR**
- The SEC documents RSS feeds per company and for the latest filings, filtered by company, CIK or form type [D1]. 8-K covers US companies; 6-K covers foreign issuers such as ASML.
- Limit: 10 requests a second. Automated clients must declare a User-Agent with a contact email [D2]. **The user has to choose that contact.**
- Titles are usually form names, not headlines, so it adds little to Finnhub.

**Central banks**
- Fed: all press releases, 20 items, newest 21 December. ECB: press releases, speeches and interviews, 15 items, newest 24 December. [verified]
- The ECB allows "free use" if information is reproduced accurately and the ECB is cited [C3].

**Publishers**
- **Dow Jones (WSJ, MarketWatch):** the terms cover RSS and allow "individual, personal and non-commercial use only". They let you "occasionally" store articles [J1]. The feed host answered 403 for robots.txt, and marketwatch.com disallows robots on its RSS page, so no feed was tested.
- **CNBC, FT:** their robots.txt files block Claude's crawler, so no feed was tested. FT's terms page did not load as text.
- **BBC Business:** 50 items, but mixed with consumer news. No RSS terms were found on the page read.

**Press-release wires**
- **PR Newswire:** the terms allow personal use but restrict reproduction "including any electronic redistribution or database storage and retrieval" [W2].
- **GlobeNewswire:** offers feeds by subject, industry and location according to a search excerpt [W3]. The site refused every request (403).
- **Business Wire:** the connection failed. Not tested.

**GDELT**
- Searches up to 3 months of worldwide coverage [Z1]. It has no tickers, so it matches on company names.
- All 4 requests got "429 Please limit requests to one every 5 seconds", even at 10 seconds apart and after a pause of over a minute. GDELT's own page tells users with API errors to use another dataset "until our transition to Spanner is complete" [Z2].

**Yahoo Finance RSS**
- Its robots.txt disallows everything on the feed host [Y1]. The terms let you "display the content that is provided in the feed, without modification", with attribution and a link. They also ban collecting data by "any automated means" without permission, and Yahoo may stop any feed at any time [Y2]. No official docs for the per-ticker feed were found.

**Google News RSS**
- Its robots.txt disallows everything for general robots except a short list of paths, and `/rss` is not on that list [G1]. According to a search excerpt, the feed's own notice limits it to "a personal feed reader for personal, non-commercial use". The older Google News terms forbid reformatting the results [G2].

**Nasdaq RSS**
- `nasdaq.com/feed/rssoutbound?symbol=…` appears in search results. The site did not answer the test client, and no terms were found.

## 6. Live test results

All requests on 2026-12-28, between 09:40 and 09:50 UTC, with the User-Agent `generic-rss-reader/1.0`.

| Request | Result |
|---|---|
| STORI, KBC (BE0003565737), all dates | 200; 483 filings |
| STORI, KBC, since 2026-10-01 | 200; 4 filings, newest published 18 December |
| STORI, document download | 200; 701 kB file |
| STORI, ASML (NL0010273215) | 200; **0 results** (not a Belgian issuer) |
| STORI, iShares Core MSCI World ETF (IE00B4L5Y983) | 200; **0 results** |
| AFM register, CSV and XML | 200; about 22,900 rows, newest that morning; ASML's Q3 results present |
| Euronext RSS, twice, 4 minutes apart | 200; the same 10 items, newest 07:20 UTC |
| Fed RSS / ECB RSS | 200; 20 and 15 items |
| BBC Business RSS | 200; 50 items |
| PR Newswire RSS | 200; 20 items, 15 of them law-firm notices |
| GDELT (KBC twice, ASML, Apple) | **429** four times |
| GlobeNewswire (robots.txt, feed list) | **403** |
| Nasdaq (robots.txt) | No answer |

**Not tested:**
- Every keyed API.
- SEC feeds, because they need a contact address. Two SEC pages requested with the generic client returned 403.
- Yahoo, Google News, CNBC, FT, MarketWatch, WSJ and EQS feeds, because of robots rules or refusals.
- AAPL headlines: no keyless per-ticker source for US stocks could be used.

One slip: CNBC's RSS overview page was opened before its robots.txt had been checked. Nothing further was requested there.

## 7. Integration notes

- **Symbol mapping:**
  - Finnhub and Massive use plain US tickers. EODHD needs a suffix per exchange, so keep a small IBKR-exchange-to-suffix table and check it against EODHD's list.
  - STORI needs an **ISIN**, which the app does not read today. The TWS API lists identifiers in `ContractDetails.secIdList`. According to a search excerpt of IBKR's docs, the ISIN depends on a CUSIP data subscription for US stocks [I1]. Test it for European contracts.
  - AFM needs a **hand-kept list** of company names per conid. Matching on names automatically could pick the wrong company.
- **Uncommitted work in this repo already maps** ASML's Amsterdam and Frankfurt listings to its NASDAQ listing for IBKR news. The same mapping would serve Finnhub, if Finnhub covers ASML at all.
- **Fetch on the server**, never in the browser, so keys stay private. Keep keys in an uncommitted local file.
- **Cache:** AFM daily, central banks hourly, EODHD only when the user asks.
- **Label by kind:** show regulator items as "company announcement", not as news.
- **Ignore sentiment fields** that vendors send along.
- **Public repo:** the source code is no problem. Do not commit real responses as test fixtures, because that would be redistribution. Saved Evidence already lives outside the repo (ADR 0003).
- **Frozen Evidence:** store title, provider, time and link only, plus the vendor's name, so one vendor's headlines can be deleted later if its terms require it.

## 8. Conflict with ADR 0004

ADR 0004 says "Third-party data services, such as Finnhub, SEC EDGAR, EODHD or FMP, are not used". Its reasons were one provider, no extra accounts or keys, and no licence terms to track. **Everything recommended here breaks that rule**, including the keyless official sources. This note does not change the ADR.

**Decided on 2026-12-28: option 3** (see the amendment in ADR 0004). The options were:

1. **Keep ADR 0004.** News stays limited to IBKR's three feeds.
2. **Allow official keyless sources only** (FSMA, AFM, Fed, ECB). No accounts or keys. Helps Belgian and Dutch stocks, not US ones.
3. **Allow free keyed services for headlines too** (Finnhub, perhaps EODHD). Closes the US and general-market gap, but brings accounts, keys and deletion duties.

Option 3 answers the question asked. Option 2 stays closest to the ADR's reasons. For option 3, the user must also decide whether **saved Evidence may hold headlines that have to be deleted** if a vendor account ends.

## 9. What could not be verified

- Whether EODHD, Marketaux or StockData.org have useful news for Euronext and Xetra tickers or UCITS ETFs. Only a free key can show this.
- Finnhub's 60 calls a minute: taken from the earlier note, not seen again.
- Whether Finnhub returns news for ETFs, or for foreign companies listed in the US.
- Whether Tiingo's free plan includes news. The pricing table did not show it clearly, and the storage ban makes it moot.
- Terms of use for AFM's export, GlobeNewswire, Nasdaq, CNBC, FT and BBC feeds.
- Whether Alpaca's paper-only account includes news for a user in Belgium.
- FMP's plan table, Google's feed notice, GlobeNewswire's feed list and IBKR's ISIN rule were seen only as search excerpts.
- Other German sources, such as the Unternehmensregister, were not investigated.
- The readings of terms here are a layperson's, not legal advice.

---

## 10. Sources

**Keyed APIs**
- [F1] Finnhub API docs (company news, market news; flags read from the page's embedded data): https://finnhub.io/docs/api/company-news
- [F2] Finnhub Terms of Service: https://finnhub.io/terms-of-service
- [E1] EODHD pricing: https://eodhd.com/pricing
- [E2] EODHD news API docs: https://eodhd.com/financial-apis/stock-market-financial-news-api
- [E3] EODHD Terms and Conditions: https://eodhd.com/financial-apis/terms-conditions
- [E4] EODHD list of exchanges: https://eodhd.com/list-of-stock-markets
- [Q1] Marketaux pricing: https://www.marketaux.com/pricing
- [Q2] Marketaux documentation: https://www.marketaux.com/documentation
- [Q3] Marketaux Terms of Use: https://www.marketaux.com/tos
- [S1] StockData.org pricing: https://www.stockdata.org/pricing
- [S2] StockData.org Terms of Use: https://www.stockdata.org/tos
- [K1] Massive ticker news docs: https://massive.com/docs/rest/stocks/news
- [K2] Massive market data terms: https://massive.com/legal/market-data-terms-of-service
- [K3] Massive pricing (from the page's embedded plan data): https://massive.com/pricing
- [P1] Alpaca news endpoint: https://docs.alpaca.markets/us/reference/news-3
- [P2] Alpaca Master Market Data Services User Agreement (PDF): https://files.alpaca.markets/disclosures/library/Alpaca+-+Market+Data+-+Master+Services+Agreement.pdf
- [P3] Alpaca market data plans: https://docs.alpaca.markets/us/docs/about-market-data-api
- [P4] Alpaca paper trading: https://docs.alpaca.markets/us/docs/paper-trading
- [H1] GNews pricing: https://gnews.io/pricing
- [H2] GNews Terms of Service: https://gnews.io/legal/terms-of-service
- [N1] NewsAPI.org terms: https://newsapi.org/terms
- [N2] NewsAPI.org pricing: https://newsapi.org/pricing
- [T1] Tiingo Terms of Use, section 1.6: https://www.tiingo.com/tos/
- [T2] Tiingo pricing: https://www.tiingo.com/about/pricing
- [A1] Alpha Vantage documentation, "Market News & Sentiment": https://www.alphavantage.co/documentation/
- [A2] Alpha Vantage premium page: https://www.alphavantage.co/premium/
- [M1] FMP pricing (403; search excerpt only): https://site.financialmodelingprep.com/pricing-plans
- [U1] Guardian Open Platform access: https://open-platform.theguardian.com/access/
- [U2] Guardian Open Platform terms: https://www.theguardian.com/open-platform/terms-and-conditions

**Regulators, exchanges and central banks**
- [R1] FSMA STORI: https://www.fsma.be/en/stori
- [R2] FSMA disclaimer and copyright: https://www.fsma.be/en/disclaimer-copyright
- [R3] AFM register "Publication of inside information", with CSV and XML export: https://www.afm.nl/en/sector/registers/meldingenregisters/openbaarmaking-voorwetenschap
- [X1] Euronext Brussels company news, which links the RSS feed: https://live.euronext.com/en/markets/brussels/company-news
- [X2] Euronext terms of use: https://www.euronext.com/en/terms-use
- [D1] SEC RSS feeds: https://www.sec.gov/about/rss-feeds
- [D2] SEC, Accessing EDGAR Data: https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data
- [C1] Federal Reserve RSS feeds: https://www.federalreserve.gov/feeds/feeds.htm
- [C2] ECB RSS feeds: https://www.ecb.europa.eu/home/html/rss.en.html
- [C3] ECB disclaimer and copyright: https://www.ecb.europa.eu/services/using-our-site/disclaimer/html/index.en.html

**Publishers, wires and aggregators**
- [B1] BBC Business RSS: https://feeds.bbci.co.uk/news/business/rss.xml
- [J1] Dow Jones terms of use, section 9: https://www.dowjones.com/terms-of-use/
- [W1] PR Newswire RSS: https://www.prnewswire.com/rss/
- [W2] PR Newswire terms of use: https://www.prnewswire.com/terms-of-use/
- [W3] GlobeNewswire feed list (403; search excerpt only): https://www.globenewswire.com/rss/list
- [Z1] GDELT DOC 2.0 API: https://blog.gdeltproject.org/gdelt-doc-2-0-api-debuts/
- [Z2] GDELT data tools page: https://blog.gdeltproject.org/data-tools/
- [Y1] Yahoo feed host robots.txt: https://feeds.finance.yahoo.com/robots.txt
- [Y2] Yahoo terms (EU): https://legal.yahoo.com/ie/en/yahoo/terms/otos/index.html
- [G1] Google News robots.txt: https://news.google.com/robots.txt
- [G2] Google News terms (old page): https://www.google.com/intl/en_us/terms_google_news.html

**IBKR**
- [I1] TWS API ContractDetails (search excerpt only): https://www.interactivebrokers.com/docs/tws-api/ref/contract-details.md
