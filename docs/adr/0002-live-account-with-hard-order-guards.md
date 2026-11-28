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

## Considered Options

- Paper-first for daily use: rejected. The user wants the app to act on the real Account.
- Allowing anything the user's IBKR options permissions allow: rejected in favour of Defined Risk only.
