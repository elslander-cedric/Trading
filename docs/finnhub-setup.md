# Finnhub setup

The Research Checklist shows Finnhub's free headlines next to IBKR's (ADR 0004): company news for US listings, and general market news. Finnhub also gives the expected Results Dates of US listings, in the checklist and in Upcoming results on the Overview tab, and fills the US calendar on the Results tab. It needs a free API key. Without one, the checklist says so and everything else works.

You do these steps yourself. The key is a secret: it goes only into `.env.local` on your Mac, which git ignores. Never paste it into a chat or commit it.

1. Create a free account at [finnhub.io](https://finnhub.io/register). Choose the free plan; don't enter a card.
2. Copy the API key from the dashboard.
3. Add it to `.env.local` in the project root (next to `package.json`):

   ```
   FINNHUB_API_KEY=paste-the-key-here
   ```

4. Restart the app, open a US stock on the Ideas tab and look at Market context and News.

## Good to know

- **What Finnhub sees:** your key, and the US tickers you research, hold, hold Options or CFDs on, have an open Trade Idea for, or follow. No quantities, values or orders.
- **Request limit:** about 60 requests a minute, not confirmed by Finnhub's own pages. A month on the Results tab takes up to 23, one per weekday, and is then kept in memory for 6 hours. If the limit is hit, the missing days are tried once more after a minute.
- **Personal use only:** Finnhub's [terms](https://finnhub.io/terms-of-service) forbid sharing its data. Don't publish screenshots or saved ideas that hold its headlines.
- **When you stop using Finnhub:** its terms require deleting all its data. Saved ideas keep headlines, so remove the Evidence items whose source starts with "Finnhub" from the idea files (ADR 0003). Where `facts.nextEarningsSource` starts with "Finnhub", clear `facts.nextEarnings` too. The app has no button for this yet.
