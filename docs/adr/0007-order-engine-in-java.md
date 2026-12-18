---
status: accepted
---

# The order engine: guards in Java, review then submit, locked to the Paper Account

Stage 2 adds manual orders. ADR 0002 lists the hard guards and ADR 0005 puts everything that talks to IBKR in the Java backend. This records how the backend applies them.

## Where the guards live

All of them are in Java, in `backend/src/main/java/trading/backend/orders/`, as plain classes with no connection, each unit-tested: `OrderGuards` (limit orders only, Defined Risk, Order Value Limit, the live-account lock), `MaxLoss` (outcome at expiry), `TradingMode`, `OrderSettings`, `OrderJournal`, and `OrderEngine`, which runs them in order. The UI and the Next.js server only carry requests: the Combo builder's preview (ADR 0006) is for display, and a request that skips it still meets every guard.

Only one class can send an order: `IbOrders`, the allow-list's order part, next to `IbRequests`, `AccountFeed` and `IbMarketData`, which have no order calls. A test fails if any other source file calls IBKR's `placeOrder`, `cancelOrder`, `reqGlobalCancel` or `exerciseOptions`. `IbOrders` builds only limit orders with a limit price, as a last check of its own. Its calls are `whatIf` (placeOrder with whatIf=true), `placeOrder`, `cancelOrder`, `openOrders` (reqAllOpenOrders) and `contracts` (contract details); it takes orderStatus, openOrder, execDetails and commission callbacks.

## The guards

- **Read-only Mode and Trading Mode.** Every backend start begins in Read-only Mode. Trading Mode is entered only by a `setTradingMode` request, and only when IB Gateway is connected, the account passes the live-account lock and an Order Value Limit is set. Any change of the IB Gateway connection, lost (1100), closed, reconnected or logged in to another account, ends it. A What-if Check is allowed in Read-only Mode, because it transmits nothing; submit and cancel are not.
- **Live-account lock (this build phase).** Orders are refused unless the connected account is a Paper Account (IBKR paper ids start with "D", such as DUR401751), or `allowLiveAccount=true` is in `orders.properties`. The default is off. This applies to the What-if Check too, since that is also a `placeOrder`. Lifting it is a deliberate edit and a restart, to be made once the order ticket has been tried on paper.
- **Order Value Limit, from a file.** `orders.properties` in the data folder (`~/Library/Application Support/Trading App/`, or `TRADING_DATA_DIR`), next to the ADR 0003 records, so it is the same for every checkout and never in the repo. It is read once at start: `orderValueLimit=5000` and `orderValueLimitCurrency=EUR`. Without a readable limit, every order is refused and Trading Mode can't start. Both the order's value (glossary: limit × quantity for Stocks and ETFs, the premium for bought Options, the Max Loss for sold Options and Combos) and its Max Loss must be within it.
- **Limit orders only.** The order type must be LMT, with a limit price. A market order is not a bad request: it reaches the guards, is refused, and is journaled as refused.
- **Defined Risk.** A Stock or ETF buy can lose limit × quantity. A Stock or ETF sell may only reduce a Position, after taking off what working sell orders already sell; it never opens a short. Options follow ADR 0006, a single Option being a Combo of one Leg.
- **What-if Check first.** An order is transmitted only after a What-if Check for the same order passed within the last 60 seconds.

## Review, then submit

`reviewOrder` runs the guards on fresh Account data (Positions, cash, working orders) and, if they pass, IBKR's What-if Check. It replies with the order value, Max Loss, margin change and commission, and a review id. `submitOrder` takes only that id, so the order sent is the order reviewed: there is nothing else to send. It is refused in Read-only Mode, after 60 seconds, for an unknown or used id, or when the account changed; otherwise the guards run once more on fresh data, because a fill or another order may have changed the Account, and the order is placed with the review id as IBKR's `orderRef`. Each review is used once. The protocol is in `docs/orders-protocol.md`.

## The Order Journal

Written by the backend, as ADR 0003 records: one JSON file per review in `order-journal/`, refused reviews included. A submitted order's file collects its IBKR order id, perm id and client id, every status change, Execution, commission, IBKR error and cancel. Each entry has room for a `tradeIdeaId`. On restart, the backend reads the journal to know which IBKR order ids are its own, so status updates of earlier orders still land in their files.

## Where the Java differs from the builder

ADR 0006 is applied as written, with these additions on the safe side: shares already covering short calls held, or committed to working sells, don't cover a new call; cash already securing short puts held, or working put sells, doesn't secure a new put; a Combo's Legs must also share one multiplier. A ComboDraft's strikes, rights, expiries and cover are not trusted: the backend reads the contracts from IBKR and the cover from the Account.

## Currencies

The limit is in one currency, but orders are in the contract's. IBKR reports exchange rates only for currencies the Account holds, and the paper account, with EUR only, had none for USD. The backend then asks IBKR's IDEALPRO forex pair, which needs a forex market data package the account didn't have (IBKR 10089 for quotes, 162 for history). So `orders.properties` can also give a currency its own limit, such as `orderValueLimit.USD=5500`: an order in USD is then held to that, with no conversion. An order in a currency with neither a rate nor its own limit is refused.

## Checked on the Paper Account (2026-12-18)

On DUR401751 through IB Gateway on 4002, client id 21:

- IB Gateway's "Read-Only API" setting refuses even a What-if Check, with IBKR error 321 ("The API interface is currently in Read-Only mode"). It had to be off for the paper login.
- A What-if Check comes back as two openOrder callbacks: the first carries only IBKR's warning that a limit far from the reference price may be rejected, the second the margin and commission. The backend waits for the figures and keeps the warning. BUY 10 AAPL LMT 300: initial margin +1,016.82 EUR, maintenance +924.38 EUR, commission 1.00 USD.
- BUY 1 AAPL LMT 200 (market about 329) was submitted as order 8 and went PendingSubmit, then PreSubmitted; openOrders listed it with the journal id as orderRef. Cancelling gave Cancelled and IBKR notice 202 "Order Canceled - reason:". Each step landed in its Order Journal file.
- A 330/340 call vertical on AAPL 2027-01-08 at a 4.00 debit: Max Loss 400 USD, initial margin +404.68 EUR, commission given as a range, 0.97 to 3.03 USD. With two calls sold for one bought, it was refused: "Naked short call: covering it needs 100 shares of AAPL; the Account holds 0."
- A sold 335 call and a sold 335 put alone were refused (no shares; 33,500 USD cash needed, 0 held), and a market order was refused as not a limit order, all before reaching IBKR.

## Considered Options

- Guards in TypeScript in the Next.js server: rejected. Java owns IBKR access (ADR 0005); a guard in front of the only class that can place orders can't be bypassed by another route.
- `backend/local.properties` for the limit: rejected. It is per checkout and also feeds Gradle; the data folder is the one place the running app's own records live.
- One "place" request that does the What-if Check and transmits at once: rejected. The Order Review must show the What-if result to the user before anything is sent.
- A fixed exchange rate in the config file: rejected. A stale rate would quietly change the limit; a limit per currency says plainly what is allowed.
