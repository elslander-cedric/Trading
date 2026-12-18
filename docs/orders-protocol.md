# Orders over the backend's WebSocket

How the Next.js server asks the Java backend for manual orders (stage 2, ADR 0007). The envelope is the backend's usual one (see `backend/src/main/java/trading/backend/ws/Dispatcher.java`): a request `{"id", "type", "params"}` gets one reply `{"id", "ok": true, "data"}` or `{"id", "ok": false, "error"}`, and events `{"event", "data"}` are pushed without an id. The typed calls are in `src/lib/backend/client.ts`, the types in `src/lib/backend/orders.ts`.

An order always takes two steps: **review**, then **submit** with the review's id. Nothing reaches IBKR as a real order any other way.

## Requests

| Type | Params | Reply |
| --- | --- | --- |
| `tradingMode` | none | `TradingModeInfo` |
| `setTradingMode` | `{"mode": "trading" \| "read-only"}` | `TradingModeInfo`, or an error saying why Trading Mode can't start |
| `reviewOrder` | an order (below) | `OrderReview` |
| `submitOrder` | `{"reviewId"}` | `{"journalId", "orderId", "state": "submitted"}` |
| `cancelOrder` | `{"journalId"}` | `{"journalId", "orderId", "state": "cancel requested"}` |
| `openOrders` | none | `[WorkingOrder]`: every working order at IBKR, from any client |
| `orderJournal` | `{"max": 50}` (1 to 500) | `[JournalEntry]`, newest first |

### Trading Mode

`TradingModeInfo` is `{mode, since, reason, account, paperAccount, liveAccountAllowed, accountLocked, orderValueLimit, limitCurrency, currencyLimits, settingsProblem, reviewValidSeconds}`. The backend starts in Read-only Mode and drops back to it whenever the IB Gateway connection changes (lost, closed, reconnected, another account). `setTradingMode` to `trading` is refused when IB Gateway is not connected, when the live-account lock applies (`accountLocked` says why) or when there is no Order Value Limit (`settingsProblem` says why). Each change is pushed as a `tradingMode` event.

### An order

One Stock, ETF or Option:

```json
{"action": "BUY", "quantity": 10, "orderType": "LMT", "limitPrice": 300, "timeInForce": "DAY", "conId": 265598, "tradeIdeaId": "optional"}
```

A Combo, by its Legs' contract ids; the action applies to the whole Combo, and the limit price is per unit, positive for a debit and negative for a credit (IBKR's convention):

```json
{"action": "BUY", "quantity": 1, "orderType": "LMT", "limitPrice": 2.10, "legs": [{"conId": 949472412, "action": "BUY", "ratio": 1}, {"conId": 949472556, "action": "SELL", "ratio": 1}]}
```

Or the Combo builder's `ComboDraft` (`src/lib/orders/combo.ts`) as it is, with an optional changed limit price:

```json
{"combo": { ...ComboDraft }, "limitPrice": 2.05, "timeInForce": "DAY", "tradeIdeaId": "optional"}
```

A draft is bought as a whole at its limit price. Only its Legs' `conid`, `action` and `ratio`, its `quantity` and its limit price are used; the backend reads strikes, rights, expiries and multipliers again from IBKR, and cover from the Account. A draft with one Leg becomes a plain Option order (a credit becomes a SELL at a positive price). `orderType` defaults to `LMT` for a draft and must be given otherwise. `timeInForce` is `DAY` (default) or `GTC`. `tradeIdeaId` links the Order Journal entry to a Trade Idea.

A malformed order (no contract, quantity not a whole number from 1, both `conId` and `legs`) gets an error reply. An order that is well-formed but breaks a guard, a market order included, gets a reply with `passed: false` and is written to the Order Journal as refused.

### OrderReview

```json
{
  "reviewId": "20261218-134720-a6c4f6",
  "passed": true,
  "refusals": [],
  "account": "DUR401751",
  "description": "BUY 10 AAPL limit 300",
  "assessment": {"kind": "stock buy", "currency": "USD", "orderValue": 3000, "maxLoss": 3000,
                 "orderValueLimit": 5500, "limitCurrency": "USD", "orderValueInLimit": 3000, "maxLossInLimit": 3000, "refusals": []},
  "whatIf": {"status": "PreSubmitted", "initMarginChange": 750, "maintMarginChange": 750, "equityWithLoanChange": 0,
             "initMarginAfter": 750, "maintMarginAfter": 750, "marginCurrency": "EUR",
             "commission": 1.0, "minCommission": null, "maxCommission": null, "commissionCurrency": "USD", "warning": null},
  "reviewedAt": "2026-12-18T13:47:22Z",
  "validUntil": "2026-12-18T13:48:22Z"
}
```

`kind` is one of stock buy, stock sell, long option, covered call, cash-secured put, combo. `orderValue` and `maxLoss` are in the contract's currency; `orderValueInLimit` and `maxLossInLimit` in the limit's. When `passed` is false, `refusals` says why (every guard that failed, or the What-if Check's IBKR error), and there is nothing to submit.

### Submit and cancel

`submitOrder` transmits exactly the reviewed order. It is refused in Read-only Mode, for an unknown or already submitted review, after `validUntil` (60 seconds after the What-if Check), when the Account changed, and when the guards, run again on fresh Account data, now refuse it. Each review can be submitted once; after a refusal, review again.

`cancelOrder` takes the Order Journal id of an order this backend placed. It needs Trading Mode. The outcome arrives as `orderStatus` events (`Cancelled`) and usually an `orderError` with IBKR's code 202.

## Events

| Event | Data |
| --- | --- |
| `tradingMode` | `TradingModeInfo` |
| `orderStatus` | `{journalId, orderId, permId, status, filled, remaining, avgFillPrice, whyHeld?}`, on each change of IBKR's status or filled quantity |
| `execution` | `{journalId, execution: {orderId, orderRef, execId, time, conId, label, side, shares, price, cumulativeQuantity, averagePrice, exchange}}`, once per Execution (per Leg for a Combo) |
| `commission` | `{journalId, commission: {execId, commission, currency, realizedPnl}}` |
| `orderError` | `{journalId, orderId, code, message}`: IBKR's errors and notices about one placed order, e.g. 201 rejected, 202 cancelled, 399 warnings |

Only orders this backend placed produce events. Each is also written to the order's Order Journal entry. The app's Next.js server relays them to the browser as Server-Sent Events at `/orders/events` (ADR 0008).

## The Order Journal

One JSON file per review in `order-journal/` in the data folder (`~/Library/Application Support/Trading App/` or `TRADING_DATA_DIR`, ADR 0003), named by the review id:

```json
{
  "schemaVersion": 1, "id": "…", "createdAt": "…", "updatedAt": "…", "account": "DUR401751", "tradeIdeaId": null,
  "state": "Cancelled",
  "ticket": {…}, "contracts": [{…}], "assessment": {…}, "whatIf": {…},
  "ibOrderId": 4, "permId": 123456789, "clientId": 21,
  "events": [{"time": "…", "kind": "review", "data": {}}, {"kind": "submitted", …}, {"kind": "status", …}, {"kind": "cancel requested", …}]
}
```

`state` is refused, what-if failed, reviewed, submitted, or IBKR's latest status. Event kinds: refused, what-if failed, review, submit refused, submitted, status, execution, commission, error, cancel requested.
