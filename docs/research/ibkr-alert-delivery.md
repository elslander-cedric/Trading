# IBKR alerts: what works on a LYNX account (tested 2026-11-28)

Status: **parked until Monday 2026-11-30.** The alerts model itself is validated (see the alerts prototype on branch `prototype/portfolio-layout-benchmark`). What's open is how alerts reach the phone.

## Requirement

From the design session: alerts must reach the phone even when the Mac is off. That rules out an app-only design unless the app moves to an always-on machine.

## Live tests on the live Account (with the user's consent)

All test alerts were deleted afterwards. The Account had no alerts before or after.

| Test | Setup | IBKR side | Delivered? |
|---|---|---|---|
| 1 | Time alert, `iTWSOrdersOnly: 0`, no email, no popup | Created; fired on time at 13:12:03 UTC | **Nowhere** (no phone push) |
| 2 | Same, `iTWSOrdersOnly: 1` | **Refused**: "Only Trade conditions can be configured for mobileTWS specific Alerts" | n/a |
| 3 | Same as 1, plus `sendMessage: 1` and an email address | Created; fired on time at 13:18:01 UTC | **Nowhere** (no email, no push) |

## Confirmed facts

- A LYNX account can create, list, inspect and delete alerts through the Client Portal Web API (`/iserver/account/{id}/alert`, `/alerts`, `/alert/{id}?type=Q`, `DELETE …/alert/{id}`).
- Time conditions (`type: 3`, value `YYYYMMDD-HH:mm:ss`) are read as **UTC**.
- After firing, a non-repeatable alert stays listed as `alert_triggered: true`, `alert_active: 1`, `order_status: "PreSubmitted"`. It does not disappear by itself.
- `iTWSOrdersOnly: 1` is not a "send to phone" switch. It makes a mobile-only alert type that only accepts trade conditions.
- IBKR's alerts have no re-arm gap, no snooze and no days-to-expiry condition (from IBKR's docs).

## Still open

1. **Does an alert made by hand in the LYNX app reach the phone?** This is untested; no manual alert was created. Test on a weekday with markets open: a price alert that is already met, with every notification option on.
2. **Is delivery switched off somewhere** (Account Management notification settings, phone notification permissions, LYNX-specific routing)? LYNX support (or dev@lynx.nl) could answer. The user would contact them.
3. Does the API list show alerts made in the LYNX app? Check while a manual alert exists.
4. Weekend effect: price alerts may only be evaluated when prices update, so retest price alerts on a weekday.

## Options once the open questions are answered

- **IBKR delivers on weekdays / after a setting change:** go back to the round-2 design. The app manages alerts and mirrors them to IBKR, and adds the re-arm gap, snooze and expiry-as-time-alert itself.
- **IBKR can't deliver:** the app evaluates alerts itself and pushes to the phone via a push service (ntfy or Pushover; the user sets it up and decides on any cost). It only runs while the Mac, app and gateway run, until stage 3 moves it to an always-on machine.

## Sources

IBKR Web API alerts docs: `https://www.interactivebrokers.com/docs/web-api/v1/endpoints/alerts/` (create-or-modify-alert, get-a-list-of-available-alerts, get-details-of-a-specific-alert, activate-or-deactivate-an-alert, delete-an-alert) and the API reference under `api-reference/trading/trading-alerts/`.
