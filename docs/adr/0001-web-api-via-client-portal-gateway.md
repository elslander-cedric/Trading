---
status: superseded by ADR-0005
---

# Use IBKR's Web API through the local Client Portal Gateway

The app is Next.js, so the IBKR Web API (REST plus a websocket) is the natural fit, and it runs through the Client Portal Gateway on the same Mac. OAuth is not available to individual LYNX accounts. We accept a manual login once a day, which IBKR does not allow us to automate.

## Spike result (2026-11-28)

- The standard IBKR Client Portal Gateway (build from April 2023) accepts a LYNX login. 2FA is approved in the phone authenticator app, so no LYNX-specific build or server setting is needed.
- These endpoints return data without any paid market-data subscription:
  - Accounts: the Account is INDIVIDUAL, EUR base, with stock and option permissions.
  - Positions: market price and value, average cost, unrealized and realized P&L.
  - Cash ledger per currency plus the base-currency total.
  - Daily P&L (`pnl/partitioned`, which needs a prior `/iserver/accounts` call).
- Gateway settings changed from IBKR's defaults:
  - Port 5055, because macOS AirPlay Receiver occupies 5000.
  - The IP allow-list is reduced to `127.0.0.1`.
- POST requests need an explicit `Content-Length`, or IBKR's edge rejects them with 400.

## Consequences

- Automated trading (stage 3) cannot rely on a session that expires every day. When we get there, we expect to move to the TWS API through a small Python service using `ib_async` and IB Gateway. That will need its own ADR.
- Option Greeks for held positions are not yet verified, because the Account held no options at spike time.
