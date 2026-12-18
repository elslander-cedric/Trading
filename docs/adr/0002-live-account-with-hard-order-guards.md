---
status: accepted
---

# Trade only the live Account, behind hard order guards

The app trades only the real LYNX Account. The Paper Account exists solely to test order features before they are switched on live. Because every bug costs real money, these guards are part of the design, not optional settings:

- The app starts in Read-only Mode every session.
- Orders are Defined Risk only.
- There are no market orders.
- An Order Value Limit applies to every order. It is set in a local config file, not in the interface, so raising it takes a deliberate edit and a restart.
- Every order goes through an Order Review with a What-if Check, and is written to the Order Journal.
- When the Gateway Session expires, the app drops back to Read-only Mode.

## Live and read-only until stage 2 (2026-12-18)

Earlier the same day the plan was to use only the Paper Account until every feature was built. The user then chose to run on the live Account, read-only: IB Gateway is logged in live and the backend defaults to its live port 4001. Two things keep it read-only until stage 2: the backend's allow-list has no order calls, and IB Gateway's Read-Only API setting is on (confirmed by the user). The Paper Account (port 4002, `IB_PORT=4002`) remains for testing order features before they are switched on live, as above. Flex reports come from the live Account.

## Stage 2: orders on paper first (2026-12-18)

The order engine (ADR 0007) applies these guards in the Java backend. For this build phase it adds a live-account lock: orders, What-if Checks included, go only to a Paper Account unless `allowLiveAccount=true` is set in `orders.properties`. The Order Value Limit lives in that same file in the data folder. IB Gateway's Read-Only API setting stays on for the live login until the lock is lifted.

## Considered Options

- Paper-first for daily use: rejected. The user wants the app to act on the real Account.
- Allowing anything the user's IBKR options permissions allow: rejected in favour of Defined Risk only.
