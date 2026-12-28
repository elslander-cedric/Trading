# Global Earnings API setup

Upcoming results and the Research Checklist show the expected Results Dates of Stocks listed in Brussels, Amsterdam, Paris and on Xetra from Global Earnings API's free plan (ADR 0004). It needs a free key. Without one, the app says so, and you can still enter dates by hand.

You do these steps yourself. The key is a secret: it goes only into `.env.local` on your Mac, which git ignores. Never paste it into a chat or commit it.

1. Create a free account at [globalearningsapi.com](https://globalearningsapi.com/). It asks for no card.
2. Create an API key in the dashboard. It is shown once.
3. Add it to `.env.local` in the project root (next to `package.json`):

   ```
   GLOBAL_EARNINGS_API_KEY=paste-the-key-here
   ```

4. Restart the app and look at Upcoming results on the Overview tab.

## Good to know

- **Dates can be wrong.** In a trial, one of ten was a week late, though marked confirmed. The app shows every date as expected. When the day matters, check the company's calendar and enter the date.
- **10 lookups a day.** Each Stock counts as one and is looked up about once a week. With more than 10 new Stocks, the rest follow on later days. Using the key elsewhere counts too. The day starts at midnight UTC.
- **What it sees:** your key, and the tickers of European Stocks you research, hold, hold Options or CFDs on, have an open Trade Idea for, or follow. No quantities, values or orders.
- **Personal use only:** its [terms](https://globalearningsapi.com/terms) forbid publishing its data in bulk, and commercial use on the free plan.
- **When you stop using it:** delete `.cache/global-earnings.json`. In the saved idea files (ADR 0003), remove the Evidence items whose source starts with "Global Earnings API", and clear `facts.nextEarnings` where `facts.nextEarningsSource` starts with it.
