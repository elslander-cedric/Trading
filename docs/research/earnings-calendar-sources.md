# Earnings calendar: where the dates can come from

Research note. Access date for all sources: **2026-12-28**.
Scope: a calendar of upcoming results for the Stocks that matter to this Account, US and European (Euronext Brussels, Amsterdam, Paris and Xetra). Free sources only; paid prices are listed for comparison.

**Already settled earlier, not repeated here:** the vendor overview (order-wizard-data-sources.md), and the news, register and licence findings (free-financial-news-providers.md). Section 9 lists what was re-checked.

Nothing was signed up for or bought, and IB Gateway was not used. No personal key was used or read. **No keyed API was meant to be tested, but one call broke that rule:** Alpha Vantage's calendar was requested once with its public `demo` key. The response was deleted and nothing here relies on it.

Labels: **[verified]** = read directly in the owner's page, code or live answer. **[vendor-claimed]** = the vendor says so, not tested. **[excerpt]** = seen only in a search result. **[unverified]** = could not be confirmed.

---

## 1. Short answer

**Recommendation:** build a small list of upcoming results from two free providers, plus a date the user can enter by hand.

| Part | Source | Why |
|---|---|---|
| US listings | **Finnhub free** | The app already uses it and has the key setup. Its earnings calendar is marked free [F1] |
| European listings | **Global Earnings API free**, after a trial by hand | The only free source found that claims Brussels, Amsterdam, Paris and Xetra, with a `confirmed` flag [G1][G2] |
| Any Stock | **A date entered by hand**, with a link to the company's own calendar | The company is the only real authority, and European companies often publish dates months ahead |

**Main reasons and limits:**

1. **IBKR has no free route.** Wall Street Horizon costs USD 49 a month, and IBKR removed fundamentals from the TWS API [I1][I2][I3]. [verified]
2. **Global Earnings API is promising but new.** It was announced on 8 December 2026 [G3]. In a small check, 5 of 6 dates on its public pages matched the companies' own. **The sixth, Engie, was a week late** (section 5).
3. **Its free plan allows 10 symbols a day** [G4]. That is enough for a weekly refresh of a personal list, not for scanning a market.
4. **Most US dates are estimates until about two weeks before.** On 28 December, two sources gave different dates for Apple's next results (section 6). Every date needs a label.
5. **This needs a new decision on ADR 0004.** Its amendment allows free providers for "headlines only" (section 8).

If the trial fails, use Finnhub for US listings and hand-entered dates for European ones.

## 2. How the app stands now

Checked in the code on this branch. [verified]

- `toQuote` in `src/lib/ideas/checklist.ts` always sets `nextEarnings` to `null`. The checklist therefore shows "Not available", with the source "IB Gateway has no free earnings calendar (ADR 0005)".
- The parser, the 14-day warning and the act-by warning are still there and tested, but have no input.
- The parser expects the old Client Portal format (`01/28/2027 Aftr Mkt`), and the source text is fixed to "IBKR snapshot (Wall Street Horizon)". Both need changing for another provider.
- ETFs already show "Not applicable to an ETF".
- `facts.nextEarnings` holds a bare date with no source. ADR 0004 finds a provider's data by the source text, so this field would be missed when deleting Finnhub data.
- No Wall Street Horizon request is in the backend's allow-list.

## 3. Comparison

| Source | Price for this use | US | Europe | Horizon | Limits | Confirmed or estimated? | Before/after market | Fit |
|---|---|---|---|---|---|---|---|---|
| **Finnhub** [F1][F2] | Free | Yes | `international` option; free access unverified | Not stated; 1 month of history | 30/s; 60/min per an earlier note | **No flag** | Yes | **US** |
| **Global Earnings API** [G1]–[G6] | Free, personal use | Yes | **Yes** [vendor-claimed] | All upcoming dates per symbol; 31-day window for market lists | **10 symbols/day** | **Flag** | Yes | **Europe, after a trial** |
| **Alpha Vantage** [A1][A2][A3] | Free | Yes | Not stated | 3, 6 or 12 months | 25/day | Not documented | Not documented | US backup |
| **EODHD** [E1][E2] | **EUR 19.99/month** add-on | Yes | Yes | Dense to about 7 months ahead | 1 call per ticker | No flag documented | Yes, or null | Paid |
| **Wall Street Horizon via IBKR** [I1][I2] | **USD 49/month** | Yes | Yes, about 10,000 companies worldwide | About 1 year, per its Apple page | One request at a time | **Yes** | Yes | Paid |
| **FMP** [M1] | Free plan exists; calendar access unverified | – | Full global coverage only in Ultimate, USD 139/month [excerpt] | – | 250/day [excerpt] | – | Yes [excerpt] | Not readable (403) |
| **API Ninjas** [N1][N2] | Upcoming dates are paid, from USD 39/month | Yes | Claimed | – | – | – | Paid | No |
| **Twelve Data** [W1] | Not in the free plan | – | – | – | – | – | – | No |
| **Benzinga via Massive** [K1] | Partner dataset; price not read | – | – | – | – | `projected` / `confirmed` | – | No |
| **Eulerpool** [U1] | 1,000 test requests | – | Claimed | – | – | Claimed | Claimed | No: a trial, and no terms found |
| **Nasdaq.com** | No documented API found | – | – | – | – | – | – | No |

EPS estimates come with Finnhub, Global Earnings API and EODHD. Finnhub also gives revenue estimates and the fiscal quarter. The calendar needs only the date, timing and period.

## 4. IBKR

- **Calls:** `reqWshMetaData` must be called once per session before `reqWshEventData`. Only one request may run at a time [I1]. [verified]
- **Subscription:** "Wall Street Horizon Corporate Event Data", at USD 49 a month for retail users and USD 149 for institutional users [I2][I4]. WSH's page offers a free one-month trial [I4]. [verified]
- **Filtering by portfolio is possible.** The installed client (1050.02) has `fillPortfolio`, `fillWatchlist` and `fillCompetitors`, a contract id, a start and end date, and a maximum number of events. IBKR's web page shows only the object, not these fields. [verified in source]
- **Coverage figures differ:** IBKR says 10,000 companies, WSH says 11,000 [I2][I4].
- **Fundamentals are gone.** Version 10.47 removed `reqFundamentalData`, its callback and the `FUNDAMENTAL_RATIOS` tick [I3]. The installed client no longer has them either. [verified]
- No other TWS API route to an earnings date was found.
- Whether LYNX sells this subscription is still [unverified].

## 5. Free calendars

### Finnhub

- `/calendar/earnings` has no premium mark. Its free tier reads "1 month of historical earnings and new updates" [F1]. How far ahead it reaches is not stated.
- Fields: date, `bmo`/`amc`/`dmh`, quarter, year, and EPS and revenue (estimate and actual). **There is no confirmed flag**, so every date must be shown as expected.
- `international=true` includes other markets. The docs do not say whether the free plan allows it.
- Without a symbol, it returns a date range for the whole market. The app could then filter locally and never send the list of held Stocks.
- Terms: personal use only, no sharing, and "All data must be deleted should your subscription to that data ends" [F2]. [verified]

### Global Earnings API (Stock Events GmbH, Germany)

- **Request:** `/v1/earnings?symbols=…&status=upcoming&latest=true` gives the next date per symbol. The free plan takes up to 10 symbols in one request [G5].
- **Fields:** date, fiscal period, `BMO`/`AMC`/`DMT`, EPS, `confirmed`, `updated_at` and FIGI identifiers. No ISIN and no revenue.
- **Coverage claimed:** 117 symbols in Brussels, 107 in Amsterdam, 585 in Paris and 1,695 on Xetra [G2]. **These include foreign companies**: Intel and Chevron are in the Brussels list. Whether KBC, UCB or AB InBev are covered could not be seen.
- **Terms:** free use is "personal, non-commercial". Reselling and publishing bulk data are banned. After a licence ends, copies may be kept "only where the agreement or law permits it" [G6]. Plan to delete, as with Finnhub.
- **The flag is not proof.** The terms say "Stored status flags do not establish independent verification" [G6].
- **Contradictions on its own pages:** the announcement says 100 free calls a day [G3], while the pricing, docs and terms say 10 [G4][G6]. The same Apple results are "Q4 2026" on NASDAQ and "Q3 2026" on Xetra [G2].

**Check against the companies' own dates** (next results, public pages only):

| Company | Global Earnings API | Company | Match |
|---|---|---|---|
| ASML | 27 January 2027 | 27 January 2027 [C1, excerpt] | Yes |
| ING | 28 January 2027 | 28 January 2027 [C2] | Yes |
| ABN AMRO | 10 February 2027 | 10 February 2027 [C3] | Yes |
| NN Group | 10 February 2027 | 10 February 2027 [C4] | Yes |
| Airbus | 18 February 2027 | 18 February 2027 [C5] | Yes |
| **Engie** | **4 March 2027** | **25 February 2027** [C6] | **No** |

Engie's page was published on 5 November, so the wrong date was not a matter of late news. The public pages do not show the `confirmed` flag for upcoming dates. Whether Engie's was marked as an estimate is therefore unknown. Six large companies are far too few to judge quality.

### Others

- **Alpha Vantage:** `EARNINGS_CALENDAR` has no premium mark and covers the next 3, 6 or 12 months for one symbol or all of them [A1]. The docs do not list the fields. Terms allow personal, non-commercial use [A3]; no storage or deletion rule was found.
- **EODHD:** the calendar is not in the free plan [E2]. The European notes in the earlier research concern its news, not this.
- **FMP:** the site refused every request (403). Prices are search excerpts.
- **API Ninjas:** the free plan is for "Evaluation and demo purposes only" and forbids storing data [N2].
- **Nasdaq.com:** neither the site nor its API host answered. A search excerpt of its legal page restricts scraping and automated capture [Q1]. Do not build on it.

## 6. Confirmed, estimated and moving dates

**How far ahead companies announce**

- **US: about two weeks.** A study of roughly 53,000 US notices from 2007 to 2012 found an average of 15 calendar days, varying widely between companies and over time [S1].
- **Europe: often months.** Examples: NN Group lists August 2027, Umicore July 2027, Siemens November 2027, and ABN AMRO February 2028 [C3][C4][C7][C8]. These are large companies, so smaller ones may differ.

**Before that, a date is a forecast.** Wall Street Horizon uses three labels: confirmed, unconfirmed (tentative, or estimated by its analysts) and inferred (from past patterns) [I5][I6]. Apple shows why this matters:

| Source on 28 December | Apple's next results |
|---|---|
| Wall Street Horizon | 28 January 2027, "UNCONFIRMED" [I5] |
| Global Earnings API | 4 February 2027 [G2] |

No announcement by Apple was found, so neither can be called right.

**How much dates vary.** In a 2014 working paper on US companies, 52.8% changed their reporting weekday from one quarter to the next, and 15% changed between before, during and after market hours [S2]. The authors also found up to 10% of dates mismatched in the data. This shows that past patterns predict poorly. It does **not** show how often an *announced* date moves; no figure for that was found.

**What this means for the app**

- Show three states: **confirmed by the company** (entered by hand, with a link), **marked confirmed by the provider**, and **expected**.
- Show an expected date as "around 28 January", never as a fact. Always show the source and when it was checked.
- When two sources disagree, show both.
- Refresh weekly, and daily once a date is within about three weeks. Show a moved date as moved.
- The existing 14-day warning starts about when an average US company confirms. Before that, the date may still change.
- Keep the before/after market timing. Results after the US close mean the price reacts the next trading day.

**SEC EDGAR confirms the past, not the future.** Item 2.02 of Form 8-K makes US companies furnish their quarterly earnings release on EDGAR [D1]. That can prove results came out, but gives no upcoming date. The earlier note found that foreign companies such as ASML use Form 6-K instead. Access needs a contact address, which was not supplied, and sec.gov answered 403. **Leave it out of the first version.**

**"Quarterly" is not a safe word.**
- EU law requires annual and half-yearly reports. It dropped the general duty to report quarterly in 2013 [D2]. NN Group, for example, reports half-yearly.
- The SEC proposed optional half-yearly reports in May 2026 [D3]. No final rule was found.
- Call the feature "Upcoming results", as the checklist does.

## 7. Europe: official sources

| Source | Upcoming dates? | Machine-readable? | Allowed? |
|---|---|---|---|
| **Companies' own calendars** | **Yes, the best source** | Different on every site | Read by hand: fine. Automated: depends on each site |
| **Euronext Live**, a calendar page per Stock | Yes [excerpt] | Web page | **No**: the terms ban robots and other tools without written permission [X1] |
| **Euronext data products** | Yes, for Oslo | XML by SFTP | Sold under an order form [X2] |
| **Deutsche Börse** | Prime Standard companies must submit a corporate calendar and keep it current [X3] | No free feed found | Terms page not found (404) |
| **FSMA STORI** | **No** | Yes, by ISIN | Yes, as already used |
| **AFM register** | No: inside information, after publication | Yes, by company name | No reuse terms found earlier |

**STORI** was tested with KBC from January 2025. It returned 32 filings, including quarterly, half-yearly and annual reports, and none was a calendar. The 2026 results filings arrived 1 to 2.5 hours after their publication time. One half-yearly report from August 2025 arrived in November. It can confirm that results came out, nothing more. [verified]

**Company calendars**
- **ABN AMRO** links one `.ics` file per event. The file for 10 February gives the exact time and was made in August [C3]. It is not a feed to subscribe to, and each file has its own address.
- **Engie** has "Add to my calendar" buttons. NN Group, Siemens, Umicore and Colruyt show plain pages. No subscription feed was found on the pages read.
- Several sites refused the test client or had moved their page: ASML, SAP, TotalEnergies, Unilever and Air Liquide refused.
- A reader per company would break often. For a handful of Stocks, copying the dates by hand once or twice a year is less work.

## 8. Fit with this app

### Which dates matter

| Group | Include? | How |
|---|---|---|
| Stock Positions | Yes | By contract id |
| Underlyings of held Options | Yes, if the Underlying is a Stock | The Position gives only the Underlying's symbol. The `contracts` request gives `underConId` |
| Underlyings of CFDs | Yes, if any are held | Same way |
| Open Trade Ideas (Draft, Ready) | Yes | The idea stores the contract id, exchange and type |
| ETFs | No | They publish no results. Say so once, not per row |

Merge duplicates by company, because one Stock can be held, optioned and researched at the same time.

### Mapping symbols

| IBKR exchange | Finnhub | Global Earnings API |
|---|---|---|
| NASDAQ, NYSE and other US | Plain ticker; `BRK B` becomes `BRK.B` | Plain ticker; share-class format unverified |
| `ENEXT.BE` | – | `.BR` |
| `AEB` | – | `.AS` |
| `SBF` | – | `.PA` |
| `IBIS` | – | `.XETRA`, not `.DE` |

- `finnhubSymbol` in `src/lib/ideas/finnhub.ts` already does the US part, including ASML's US listing.
- Tickers can differ between IBKR and a provider. Compare the company name the first time and keep the match by contract id.
- Global Earnings API has no ISIN lookup. It searches by name, ticker or FIGI [G7].
- "Not covered" must look different from "no results planned".

### Privacy

ADR 0004 says providers get "the ticker, never anything about the Account". Today that means tickers being researched. **A calendar would send the tickers of all Positions, again and again**, which comes close to sending the portfolio. Finnhub's whole-market request avoids this. Global Earnings API's free limit does not allow it.

### Smallest useful version

1. One list, "Upcoming results", sorted by date: company, date, before/after market, label, source, and why it is listed (Position, Option or Trade Idea).
2. US dates from Finnhub.
3. A hand-entered date with a link, which wins over any provider.
4. The same date in the Research Checklist, so the existing warnings work again.
5. European dates from Global Earnings API, only after the trial.

Leave out: month view, EPS estimates, notifications and past results. Steps 1 to 4 are useful even if step 5 never happens.

**Suggested trial for step 5:** the user makes a free key and looks up about 10 European Stocks over one or two days, including small Belgian ones. Compare each date and its `confirmed` flag with the company's page. One wrong date marked confirmed is a reason to stop.

### Conflict with ADR 0004

- The amendment "covers headlines only; prices, fundamentals and the rest still come from IBKR". **Any outside earnings date falls outside it**, including one from Finnhub. A new amendment is needed first.
- It fits the ADR's other conditions: free, a key in `.env.local`, and deletable by provider name, once `facts.nextEarnings` also records its source.
- Global Earnings API would add a second outside account.
- Hand-entered dates need no provider.
- ADR 0005 stays correct: IB Gateway has no free earnings date.

## 9. What could not be verified

- Finnhub: how far ahead it reaches, how good its dates are, and whether the free plan returns European companies. The 60 calls a minute were not seen again.
- Global Earnings API: coverage of Belgian companies, smaller companies, and the accuracy of `confirmed`.
- Alpha Vantage: its fields and European coverage.
- FMP: everything, because the site refused access.
- How often an announced date later moves.
- Euronext's rule on issuers' calendars, and Deutsche Börse's terms for its public pages.
- Whether LYNX offers Wall Street Horizon.
- SEC documents on sec.gov (403). The Form 8-K rule comes from the SEC's text in the Federal Register.
- The readings of terms are a layperson's, not legal advice.

**Re-checked from earlier notes:** the WSH price and requirement, the TWS API's removal of fundamentals, EODHD's plan and EUR 19.99 add-on, Alpha Vantage's 25 calls a day, Finnhub's terms and free calendar, Euronext's terms, and STORI. All still hold. **Not re-checked:** the AFM register, Twelve Data's price and SEC access rules.

## 10. Questions for the user

1. **May ADR 0004 be widened to earnings dates** from free providers?
2. **May a provider see the tickers of all Positions?** If not, use Finnhub's whole-market request for the US and hand-entered dates for Europe.
3. **Do you want to try Global Earnings API?** It needs a free account that only you can create. No card is asked for.
4. **Are hand-entered dates acceptable** for European Stocks, if the trial fails?
5. **Should saved Evidence keep a provider's date**, knowing it may have to be deleted when the account ends?

---

## 11. Sources

**IBKR and Wall Street Horizon**
- [I1] TWS API, WSH introduction, metadata and event data: https://www.interactivebrokers.com/docs/tws-api/doc/wall-street-horizon/introduction.md, https://www.interactivebrokers.com/docs/tws-api/doc/wall-street-horizon/meta-data.md and https://www.interactivebrokers.com/docs/tws-api/doc/wall-street-horizon/event-data.md. Fields read from `WshEventData.java` and `WshEventDataRequest.proto` in the installed TWS API 1050.02
- [I2] IBKR research and news prices: https://www.interactivebrokers.com/en/pricing/research-news-services.php
- [I3] TWS API 2026 release notes, 10.47: https://www.ibkrguides.com/releasenotes/prod-2026.htm
- [I4] WSH's page for IBKR users: https://www.wallstreethorizon.com/interactive-brokers
- [I5] WSH, Apple's earnings dates: https://www.wallstreethorizon.com/apple-earnings-calendar
- [I6] WSH, earnings calendar and date status: https://wallstreethorizon.com/earnings-calendar

**Calendar providers**
- [F1] Finnhub earnings calendar docs (flags read from the page's embedded data): https://finnhub.io/docs/api/earnings-calendar
- [F2] Finnhub Terms of Service: https://finnhub.io/terms-of-service
- [G1] Global Earnings API, coverage: https://globalearningsapi.com/coverage
- [G2] Exchange pages: https://globalearningsapi.com/exchanges/euronext-brussels, https://globalearningsapi.com/exchanges/euronext-amsterdam, https://globalearningsapi.com/exchanges/euronext-paris, https://globalearningsapi.com/exchanges/xetra and https://globalearningsapi.com/exchanges/nasdaq
- [G3] Announcement: https://stockevents.app/en/blog/introducing-global-earnings-api-opening-the-earnings-data-behind-stock-events
- [G4] Pricing and limits: https://globalearningsapi.com/pricing and https://globalearningsapi.com/docs/rate-limits
- [G5] Endpoints: https://globalearningsapi.com/docs/reference/earnings and https://globalearningsapi.com/docs/reference/calendar
- [G6] Terms of Use, 12 November 2026: https://globalearningsapi.com/terms
- [G7] Symbol search: https://globalearningsapi.com/docs/reference/symbols
- [A1] Alpha Vantage documentation, "Earnings Calendar": https://www.alphavantage.co/documentation/
- [A2] Alpha Vantage limits: https://www.alphavantage.co/premium/
- [A3] Alpha Vantage terms (PDF): https://www.alphavantage.co/terms_of_service/
- [E1] EODHD calendar API: https://eodhd.com/financial-apis/calendar-upcoming-earnings-ipos-and-splits
- [E2] EODHD pricing: https://eodhd.com/pricing
- [M1] FMP pricing (403; search excerpt only): https://site.financialmodelingprep.com/pricing-plans
- [N1] API Ninjas earnings calendar: https://api-ninjas.com/api/earningscalendar
- [N2] API Ninjas pricing: https://api-ninjas.com/pricing
- [W1] Twelve Data pricing: https://twelvedata.com/pricing
- [K1] Massive, Benzinga earnings: https://massive.com/docs/rest/partners/benzinga/earnings
- [U1] Eulerpool earnings calendar: https://eulerpool.com/blog/earnings-calendar-api-2
- [Q1] Nasdaq legal page (search excerpt only): https://www.nasdaq.com/legal

**Companies**
- [C1] ASML, Q4 and full-year 2026 results (search excerpt only): https://investor.asml.com/events/event-details/q4-and-full-year-2026-financial-results
- [C2] ING, 3Q2026 press release with calendar (PDF): https://ing.com/binaries/content/assets/documents/results/3q2026/3q2026-ing-press-release.pdf
- [C3] ABN AMRO financial calendar: https://www.abnamro.com/en/investor-relations/financial-calendar
- [C4] NN Group financial calendar: https://www.nn-group.com/investors/financial-calendar
- [C5] Airbus events: https://www.airbus.com/en/investors/upcoming-events-presentations
- [C6] Engie, FY 2026 results: https://www.engie.com/en/explore/agenda/full-yeary2026yresults-fy-2026/ and https://www.engie.com/en/investors/financial-agenda-and-contacts/
- [C7] Siemens financial calendar: https://www.siemens.com/en-us/company/investor-relations/financial-calendar/
- [C8] Umicore financial calendar: https://www.umicore.com/en/investor-relations/financial-calendar/
- Colruyt financial calendar: https://www.colruytgroup.com/en/investor-relations/aandeelhoudersinformatie1/financial-calendar

**Exchanges, regulators and law**
- [X1] Euronext terms of use: https://www.euronext.com/en/terms-use
- [X2] Euronext Oslo Børs Financial Calendar: https://www.euronext.com/en/products-services/euronext-oslo-bors-financial-calendar
- [X3] Deutsche Börse, Prime Standard factsheet (PDF): https://www.cashmarket.deutsche-boerse.com/resource/blob/4508478/be34ec133fdbd22d9510c10b518f42de/data/Factsheet%20Prime%20Standard%20EN.pdf
- FSMA STORI: https://www.fsma.be/en/stori
- [D1] SEC on Form 8-K Item 2.02, in the proposal "Semiannual Reporting": https://www.federalregister.gov/documents/2026/05/07/2026-09095/semiannual-reporting
- [D2] Directive 2013/50/EU, recitals 4 to 6, read at: https://www.legislation.gov.uk/eudr/2013/50/contents/data.html
- [D3] The same proposal as [D1]; the SEC's page for it (search excerpt only): https://www.sec.gov/rules-regulations/2026/05/s7-2026-15

**Studies**
- [S1] Boulland and Dessaint, "Announcing the Announcement", April 2015 (PDF): https://www.wiwi.hu-berlin.de/en/Professorships/bwl/finance/seminars/papers-fin-acc-res-seminars/15s/boulland.pdf
- [S2] deHaan, Shevlin and Thornock, "Market (In)Attention and Earnings Announcement Timing", February 2014, abridged (PDF): https://www.uts.edu.au/sites/default/files/aut14feb27DeHaan.pdf

---

## Addendum: two sites the user suggested (read 2026-12-28)

Neither can feed the app. Their layouts did shape the Results tab: a week at a time, with companies under before open and after close.

- **Earnings Whispers:** its terms ban "bots, crawlers, spiders, scripts, headless browsers, or any automated means". Its data page offers licensed feeds from USD 2,495 a month. Reading the calendar by hand is allowed for personal use, and it can hide unconfirmed dates, so it is a useful check. Sources: https://www.earningswhispers.com/calendar, https://www.earningswhispers.com/terms and https://www.earningswhispers.com/data
- **Polymarket:** its earnings page showed only a few companies a day, with no source or confirmed label. Its terms ban scraping, and its public API documents no earnings calendar. It bars people in Belgium from trading, but not from reading. Sources: https://polymarket.com/earnings, https://polymarket.com/tos and https://docs.polymarket.com/

## Addendum: Global Earnings API trial (2026-12-28)

One request on the free plan for ten Stocks: KBC, UCB, Umicore, Melexis, Barco and Kinepolis (Brussels), ING (Amsterdam), Engie (Paris), Siemens and SAP (Xetra).

- **Coverage:** all ten were found, the smaller Belgian companies included. The free plan does return the `confirmed` flag.
- **Dates:** nine of ten matched the companies' own. Engie was again a week late (4 March 2027 instead of 25 February).
- **The flag failed the test:** all ten were marked confirmed, the wrong Engie date included. It can't be used to tell confirmed dates from expected ones.
- **Fiscal periods are unreliable:** Barco's full-year 2026 results were labelled Q1 2027, and Siemens' first quarter of fiscal 2027 was labelled Q4 2026.
- **Limits of this check:** ten Stocks on one day. The companies' dates for Melexis, Barco, Kinepolis and SAP came from search excerpts of their own pages, as those pages refused access.
- **Free plan:** no time limit is stated, but the terms let the provider end free features. Sources: https://globalearningsapi.com/pricing and https://globalearningsapi.com/terms
