---
status: accepted
---

# The order screens: one order ticket for the page, pushed events relayed to the browser

Stage 2's screens sit on the order engine (ADR 0007). The engine is the guard; the screens carry requests and show its answers. Three choices shape them.

## One Order Ticket, opened from anywhere

Orders start in four places: a Position, a search on the Orders tab, the Combo builder and a Trade Idea. The page has one Order Ticket, a modal dialog mounted next to the mode indicator, and each place opens it with what it knows (`openOrderTicket` in `src/components/OrderTicket.tsx`): a Stock or ETF by its contract id, optionally with side, quantity, limit and a Trade Idea, or a Combo Draft. A single Option is a Combo Draft of one Leg, as the engine treats it. Ticket, Order Review and the placed order's status are three steps of that same dialog, so the review is always the step before submit and nothing else on the page can submit.

The ticket's arithmetic and hints (`src/lib/orders/ticket.ts`) help fill it in and are not guards: the engine checks the order again whatever the browser sent. The ticket adds one hint the engine doesn't give: a limit at or through the market (a buy at or above the ask, a debit above the Combo's mid) may fill at once. It was added after a paper test filled a Combo whose debit was set above a mid that was lower than expected.

## Pushed events reach the browser through the Next.js server

The browser never talks to the backend (ADR 0005), but the backend pushes Trading Mode changes and order status as events on its WebSocket. A Route Handler, `src/app/orders/events/route.ts`, relays them to the browser as Server-Sent Events, and one shared `EventSource` per page hands them to the mode indicator, the ticket and the Orders tab (`src/components/orderEvents.ts`). The handler also sends the current Trading Mode every five seconds: asking keeps the backend connection open, which pushed events need, and a change missed while it was down still arrives. When the backend can't be reached the stream ends and the browser reconnects by itself.

So the mode indicator drops back to Read-only when the backend does, without a reload, and the ticket shows a placed order's status and IBKR's notices as they come. The Orders tab reloads its lists when an order event arrives.

## Trade Ideas and orders, linked through the Order Journal

The ticket passes a Trade Idea's id with the review, the engine writes it into the Order Journal entry, and after a successful submit the server marks the idea Ordered, reading the link from the backend's journal rather than trusting the browser. Closed Trades on the Trades tab find their idea the same way: the journal entry holds IBKR's execution ids, which Flex reports as `ibExecID`, and the order's perm id, which Flex reports as `ibOrderID`. No extra store is needed.

The Entry Drift threshold (2% by default) is in `orders.properties` as `ideaEntryDriftPercent`, read by the Next.js server: every order setting stays in one file outside the repo and the interface. It is a warning, not a guard, so it doesn't belong to the engine; the backend ignores keys it doesn't know.

## Checked on the Paper Account (2026-12-18)

On DUR401751 through IB Gateway on 4002 (backend client id 23), driven in a headless Chromium on the app itself:

- Trading Mode on through the confirm step naming the Account and the limits. Switching back from another client reached the open page as a pushed `tradingMode` event within 0.1 s.
- BUY 1 AAPL LMT 200 (market about 338), from a search on the Orders tab: What-if +104.45 EUR initial margin, commission 1.00 USD. Submitted as order 2, which showed PendingSubmit, PreSubmitted then Submitted, listed on the Orders tab and cancelled there: Cancelled, IBKR 202.
- An AAPL 2026-12-28 340/345 call vertical from the Combo builder (mid 1.79) at a 0.05 debit: Max Loss 5 USD, commission 0.97 to 3.02 USD. Order 8, PreSubmitted, cancelled from the ticket: Cancelled, IBKR 202.
- A Ready Trade Idea (buy 2 AAPL, entry 300): the ticket flagged the price, 337.65, as 12.5% from the entry, the review passed, order 10 was submitted and cancelled, the Order Journal entry carries the idea's id, and the idea became Ordered.
- The mistake behind the marketable warning: a 340/345 vertical expiring the same day at a 0.50 debit, its mid being 0.39, filled at 0.41 (order 4). It was closed at once with a 0.35 credit (order 6), leaving the paper Account as it was.
- Without `orders.properties`, `setTradingMode` is refused with "No Order Value Limit: …/orders.properties does not exist.", the reason the indicator shows.

## Considered Options

- Polling the Order Journal from the browser instead of relaying events: rejected. It would lag, and the mode indicator would only catch a drop to Read-only Mode on the next poll.
- A WebSocket from the browser to the Next.js server: rejected as more machinery than one-way events need; Server-Sent Events reconnect by themselves.
- The ticket inside each tab (Ideas, Options, Positions): rejected. Three copies of the review step would be three chances for one to skip it.
- Open orders and the journal on the Positions tab: rejected. The journal grows long, and Positions already lists IBKR's open orders read-only; cancel and the journal got the Orders tab.
- Marking a Trade Idea Ordered only once its order fills: rejected for now. Ordered means the order was placed, as the glossary had it; a cancelled order leaves the idea Ordered, and the journal shows what happened.
