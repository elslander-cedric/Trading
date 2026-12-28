# Setting up IBKR Flex reports

The app reads year-to-date realized P&L and dividends from an IBKR **Activity Flex Query**, fetched through the **Flex Web Service**. This is separate from the daily gateway login, and needs a token.

You do these steps yourself in LYNX Account Management (the Client Portal). The token is a secret: it goes only into `.env.local` on your Mac, which git ignores. Never paste it into a chat or commit it.

Sources: [IBKR Flex Web Service docs](https://www.interactivebrokers.com/docs/web-api/flex-web-service/introduction/), [Enable Flex Web Service](https://www.ibkrguides.com/clientportal/performanceandstatements/flex-web-service.htm), [Activity Flex Query](https://www.ibkrguides.com/clientportal/performanceandstatements/activityflex.htm).

## 1. Create the Activity Flex Query

1. In Account Management, open **Performance & Reports → Flex Queries**. If you can't find it there, use **Menu → Reporting → Flex Queries**.
2. Under **Activity Flex Query**, click **+**.
3. Name it `trading-app-ytd`.
4. Under **Sections**, add these two. Select **all fields** in each, so the app has what it needs and we can trim later.
   - **Trades.** If it asks for a level of detail, choose **Execution** only, not Order or Closed Lots. Otherwise trades are counted twice.
   - **Cash Transactions.** Tick at least *Dividends*, *Payment in Lieu of Dividends* and *Withholding Tax*.
5. Under **Delivery Configuration**, set:
   - **Format:** XML
   - **Period:** Year to Date
6. Leave **General Configuration** on its defaults, then **Continue → Create**.
7. Note the **Query ID** shown next to the new query.

## 2. Enable the Flex Web Service and create a token

1. Open **Performance & Reports → Flex Queries → Flex Web Service Configuration**.
2. Click the gear icon and switch the service on.
3. Click **Generate A New Token**.
   - **Expiry:** choose the longest you're comfortable with. You'll need a new token when it expires.
   - **IP address:** optional. Leave it empty unless your home IP is fixed.
4. Copy the token.

## 3. Put both values in `.env.local`

Create `.env.local` in the project root (next to `package.json`) with:

```
IBKR_FLEX_TOKEN=paste-the-token-here
IBKR_FLEX_QUERY_ID=paste-the-query-id-here
```

Restart `npm run dev` so the app picks them up. The page then shows a **Realized this year** section. If something is wrong, it shows IBKR's error message instead, such as "Token is invalid" (1015) or "Token has expired" (1012).

## Notes

- **Rate limit:** IBKR allows 1 request per second and 10 per minute per token. Flex data only changes once a day, so the app caches each report for 6 hours.
- **When IBKR refuses the token or query** (errors 1010 to 1016), or locks it after too many failures (1025), the app waits 6 hours before asking again, also across restarts. IBKR doesn't say how long a lock lasts. A changed token or query id in `.env.local` is tried at once after a restart. If you corrected something in the Client Portal instead, stop the app and delete `.cache/flex-pause.json` before starting it again.
- **New token:** generating a new token invalidates the old one. Update `.env.local` when you do.

## 4. Extend the query for history

The comparison by Instrument Type and the Trades tab need more than year to date. They use the same `trading-app-ytd` query: the app fetches it one calendar year at a time with a date range (`fd`/`td`), and that range overrides the saved Year to Date period. The Income tab keeps working, because it ignores the sections it does not use.

1. In **Flex Queries**, edit `trading-app-ytd`.
2. Under **Sections**, add these and select **all fields** in each:
   - **Prior Period Positions**: each instrument's price and MTM P&L per day.
   - **Option Exercises, Assignments and Expirations**.
   - **Change in NAV**: used to check that ETF + Stock + Option + Other adds up to the Account's change.
3. In **Cash Transactions**, tick **all types**, so interest and fees come in as well as dividends and withholding tax.
4. Leave **Trades** at **Execution** level only, and leave the period on **Year to Date**.
5. If **General Configuration** offers **Breakout by Day**, set it to **Yes**.
6. Save. The Query ID stays the same, so `.env.local` needs no change.

**History depth:** IBKR serves the four previous calendar years plus the current year to date. The app keeps each closed year in a gitignored local cache (`.cache/flex/<year>.json`), so it is fetched once. The current year comes from the usual 6-hourly fetch, so the history needs no extra request for it. That fetch also passes a range (1 January to yesterday): with Breakout by Day, IBKR generated the saved Year to Date period in over 2.5 minutes, but the same days given as a range in under 10 seconds.

**Checked on a real report (2026-11-28, range 2025-11-03 to 2025-11-28):**
- A date range in the request (`fd`/`td`) overrides the saved Year to Date period.
- With Breakout by Day on, the reply holds **one `FlexStatement` per trading day**, each with its own sections. Any parser must read all of them, not just the first.
- **Prior Period Positions** has one row per position per day, with `date`, `price`, `priorMtmPnl` (in the position's currency) and `fxRateToBase`. It has no quantity or position value. A position appears from the day after it was opened. The opening day's MTM is in the Trade's `mtmPnl`.
- **Trades** has `fifoPnlRealized`, `mtmPnl`, `openCloseIndicator` (O/C), `notes` and `ibCommission`.
- Both sections have `subCategory="ETF"` for ETFs, so Flex tells ETFs from Stocks without `/trsrv/secdef`.
- **Change in NAV** moves on days without positions (FX on non-EUR cash), which is what the Other line captures.

## 5. Add Commission Details for the costs summary

The Performance tab's **Costs & charges** reads commissions, transaction taxes and currency conversion costs from **Trades**, and interest paid and other fees from **Cash Transactions** (all types, step 4). IBKR's commission on a trade includes exchange and regulatory fees. To show those separately, add one more section:

1. In **Flex Queries**, edit `trading-app-ytd`.
2. Under **Sections**, add **Commission Details** and select **all fields**. The app reads `tradeID` and the charge fields: `brokerExecutionCharge`, `brokerClearingCharge`, `thirdPartyExecutionCharge`, `thirdPartyClearingCharge`, `thirdPartyRegulatoryCharge`, `regFINRATradingActivityFee`, `regSection31TransactionFee`, `regOther` and `other`.
3. Save. The Query ID stays the same.

Without it, the summary still works and says that exchange and regulatory fees are included in commissions. Transaction taxes such as the TOB come from the Trades section's `taxes` field, which "all fields" already includes; they show only when IBKR collected them.

The local cache moved to version 2, then 3 (step 6), to keep `taxes`, Commission Details and the new fields. Years cached in the older format stay on screen and are fetched again once in the background.

## 6. Add Transaction Fees for Year Statements

The Year Statements on the Income tab read Cash Transactions and Trades, which the query already has, plus one more section for naming the TOB.

1. In **Flex Queries**, edit `trading-app-ytd`.
2. Under **Sections**, add **Transaction Fees** with **all fields**. The app reads `taxDescription`, `taxAmount`, `currency`, `fxRateToBase` and `date`. In the XML it is `<TransactionTaxes>` with one `<TransactionTax>` per row. Without it the statement still shows the trades' total `taxes`, but cannot tell the TOB from other countries' transaction taxes.
3. Check that **Cash Transactions** still has **all fields**, so `description` and `issuerCountryCode` come in: the dividends' country of the payer and the withholding's country (IBKR ends the description with e.g. "- US Tax") come from them.
4. Check that **Trades** has the **Taxes** field (`taxes`).
5. Save. The Query ID stays the same.

The cached past years (`.cache/flex/`) did not keep these fields, so the cache version went up and the app fetches the four past years again, once, in the background (about two minutes). Until then they show as "Fetching earlier years" on the Performance, Trades and Income tabs.

**Not yet checked on a real report:** the Transaction Fees section's element and field names are from IBKR's Flex reference; the cached reports of 2022 to 2025 were saved without that section, `taxes`, `description` and `issuerCountryCode`.

## 7. CSV export

The CSV downloads (Trades and Income tabs) need nothing more than step 4: Executions come from **Trades**, Cash Movements from **Cash Transactions** with all types ticked. The Cash Movements' Description column is Flex's `description` field, which "all fields" includes. Years cached before the export existed were stored without it, so their Description stays empty; delete `.cache/flex/<year>.json` to fetch a year again with it.

## 8. Add Open Positions for projected dividends

The Income tab's projected dividends need today's quantity and value of each holding. They come from IB Gateway when it is logged in to the same Account as the Flex report. When it is not (for instance on the Paper Account), the app reads them from the report's **Open Positions** section instead:

1. In **Flex Queries**, edit `trading-app-ytd`.
2. Under **Sections**, add **Open Positions** and select **all fields**. If it asks for a level of detail, choose **Summary**. The app reads `conid`, `symbol`, `assetCategory`, `currency`, `position`, `positionValue` and `fxRateToBase`, and ignores Lot rows.
3. Save. The Query ID stays the same.

Without it, the projection still works from the Flex history, but repeats each last payment as it was and shows no yield. The per-share amount comes from the **Cash Transactions** `description` field, which "all fields" already includes.
