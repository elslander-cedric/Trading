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
- **New token:** generating a new token invalidates the old one. Update `.env.local` when you do.
