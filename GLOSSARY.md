# Trading

A personal trading app for one person's brokerage account at LYNX (an introducing broker of Interactive Brokers).

## Language

**Account**:
The single live LYNX brokerage account the app connects to. There is exactly one, and it is never simulated.
_Avoid_: Portfolio (for the account itself), profile, user

**Instrument**:
Something tradable at the broker: a Stock, an ETF, an Option or a CFD.
_Avoid_: Security, ticker, symbol (a symbol only identifies an Instrument)

**Stock**:
A share in a single listed company.
_Avoid_: Equity, share

**ETF**:
An exchange-traded fund, traded like a Stock but holding a basket of assets.
_Avoid_: Fund, tracker

**Option**:
A listed contract giving the right to buy (call) or sell (put) an underlying Instrument at a strike price until expiry.
_Avoid_: Derivative, contract (on its own)

**CFD**:
A contract for difference: it pays the change in an underlying's price without owning it. Traded on the Account in 2023 and 2024.
_Avoid_: Derivative, contract (on its own)

**Paper Account**:
The simulated IBKR account linked to the Account, used only to test the app's order handling. Never used for day-to-day trading.
_Avoid_: Demo, sandbox, test account

## Portfolio

**Position**:
A holding of one Instrument in the Account, with its quantity and market value.
_Avoid_: Holding, asset

**Base Currency**:
The currency all totals are shown in: EUR. Each Position keeps its own currency as well.
_Avoid_: Home currency, reporting currency

**Daily P&L**:
The change in value of a Position, or of the whole Account, since the previous close.
_Avoid_: Day change, today's gain

**Unrealized P&L**:
The difference between a Position's current market value and what was paid for it.
_Avoid_: Paper gain, open profit

## Ordering

**Read-only Mode**:
The state in which the app cannot send orders. Every session starts in it, and so does every reconnect to IB Gateway. A What-if Check is still allowed: it sends nothing.
_Avoid_: Safe mode, view mode

**Trading Mode**:
The state in which the app may send orders, entered only by an explicit switch for the current session. Any change of the IB Gateway connection ends it.
_Avoid_: Live mode, armed

**Order Ticket**:
The form where the user fills in one order (side, quantity, limit price, time in force) before its Order Review. It is opened from a Position, the Orders tab, the Combo builder or a Trade Idea. Its figures help; the Order Review's are the ones that count.
_Avoid_: Order form, order entry, trade window

**Order Review**:
The screen showing everything about an order before it is sent. Nothing reaches the broker without passing through it: the order is sent by the review's id, within 60 seconds of its What-if Check.
_Avoid_: Confirmation, preview

**Order Value Limit**:
The maximum value a single order may have, €5,000 to start. Value means quantity × limit price for Stocks and ETFs, the premium paid for bought Options, and the Max Loss for sold Options and Combos. Anything above it is refused before reaching the Order Review. It is set in `orders.properties` in the data folder, optionally with a limit of its own per order currency (ADR 0007).
_Avoid_: Max order size, cap

**Combo**:
One order made of several Legs that execute together, such as an option spread.
_Avoid_: Spread order, strategy, multi-leg order

**Leg**:
One Instrument, with its side and ratio, within a Combo.
_Avoid_: Component, part

**Max Loss**:
The most an order's resulting position can lose if the market moves fully against it.
_Avoid_: Risk, worst case

**Defined Risk**:
The property of an order whose Max Loss is known and finite. The app sends only Defined Risk orders. In a Combo, every short Leg must be covered: a short call by a long call or by held shares (a Covered Call), a short put by a long put or by cash (a Cash-secured Put). Verticals, iron condors and butterflies cover themselves (ADR 0006).
_Avoid_: Covered (on its own), safe trade

**Covered Call**:
A short call covered by shares of the Underlying already held in the Account, a whole multiplier's worth (usually 100) per contract.
_Avoid_: Buy-write (that buys the shares in the same order), overwriting

**Cash-secured Put**:
A short put backed by cash in the Option's currency equal to strike × multiplier per contract, enough to buy the shares if assigned.
_Avoid_: Naked put (that is the uncovered kind the app refuses)

**Breakeven**:
An Underlying price at expiry at which a Combo neither makes nor loses money, net of the price paid or received.
_Avoid_: Break-even point, zero line

**Combo Draft**:
A Combo put together in the Combo builder, with a limit price suggested at the Legs' mid. It is handed to the order ticket and is not an order: the order engine checks it again before any Order Review.
_Avoid_: Order (for the draft), strategy, ticket

**What-if Check**:
IBKR's evaluation of an order's margin and commission impact without sending it. Every Order Review includes one.
_Avoid_: Simulation, dry run

**Order Journal**:
The app's own permanent record of every Order Review, refused ones included, and of every order it sent, with every status change, Execution and cancel. One JSON file per review, written by the backend (ADR 0003, ADR 0007).
_Avoid_: Log, history, trade log

## Connection

**Gateway Session**:
The daily login to IBKR in IB Gateway on this Mac (ADR 0005). It replaced the Client Portal gateway's browser login (ADR 0001), which the app no longer uses. When it expires, the app falls back to Read-only Mode until the user logs in again.
_Avoid_: Connection, login (on its own)

## Market

**Underlying**:
The Instrument an Option is written on.
_Avoid_: Base, stock (when referring to an Option's underlying)

**Option Chain**:
All listed Options of one Underlying, arranged by expiry and strike. The Options tab shows one expiry at a time, calls and puts around the Underlying's price, with quote, implied volatility and delta from IBKR.
_Avoid_: Option table, chain (on its own)

**Watchlist**:
A user-chosen list of Instruments whose prices the app shows.
_Avoid_: Favourites, list

## Performance

**Net Liquidation Value**:
What the Account would be worth if every Position were closed at current prices, cash included, in the Base Currency.
_Avoid_: Account value, equity, balance

**Time-weighted Return**:
The Account's return with deposits and withdrawals taken out, so it measures how the investments did, not how much money was added. The app's default return measure.
_Avoid_: Performance, gain, ROI

**Money-weighted Return**:
The Account's return including the timing and size of deposits and withdrawals: what the money actually earned.
_Avoid_: IRR (in the interface), personal return

**Allocation**:
How the Net Liquidation Value is split across a dimension, such as instrument type or sector, as fractions of the whole.
_Avoid_: Breakdown, exposure, diversification

**Benchmark**:
A market index the Account's Time-weighted Return is compared with, tracked through an accumulating ETF so dividends are included: MSCI World (IWDA) and S&P 500 (SXR8).
_Avoid_: Index (on its own), comparison, market

**Drawdown**:
How far the Account is below its highest Time-weighted Return so far, as a fraction of that high. The deepest Drawdown is the largest fall from a high to a later low.
_Avoid_: Loss, dip, decline

**Instrument Type**:
One of ETF, Stock, Option or CFD, the dimension the Account's results are split by. An Option or CFD is always its own Instrument Type, whatever its Underlying. Cash belongs to none.
_Avoid_: Product type, asset class, category

**Type P&L**:
What one Instrument Type earned in a period, in the Base Currency: realized and unrealized P&L, plus dividends net of withholding tax, minus commissions. Shown cumulatively, day by day.
_Avoid_: Return (it is an amount, not a percentage), performance

**Other**:
The part of the Account's change in Net Liquidation Value, after deposits and withdrawals, that belongs to no Instrument Type: interest, account fees and currency results, both on cash and on Positions held in other currencies. The Instrument Types plus Other add up to the whole.
_Avoid_: Rest, unallocated, cash P&L

**Costs**:
What the Account paid in a period, in the Base Currency: commissions, exchange and regulatory fees, transaction taxes, currency conversion commissions, market data and other fees, and interest paid. Refunds lower them. Interest received, the spread on conversions, CFD financing and stock borrow fees are not part of them.
_Avoid_: Fees (for the whole), charges, expenses

**Traded Value**:
The value of the trades in a period, quantity × price × multiplier in the Base Currency: a CFD's full exposure, an Option's premium. Currency conversions are not counted. Costs are shown as a share of it.
_Avoid_: Turnover, volume, notional

## Tax

**Year Statement**:
One calendar year's dividends (gross, by country of the payer), withholding tax (foreign and Belgian), interest received and paid, transaction taxes (TOB) and realized P&L by Instrument Type, as IBKR's Flex reports them, each with its Flex source. Gathered for the user's own tax return; it is not tax advice and decides nothing about what to declare. Cash counts in the year it was paid, trades in the year they were made.
_Avoid_: Tax report, tax certificate, fiscal statement

**Withholding Tax**:
Tax kept back from a dividend or interest payment before it reaches the Account. Foreign when another country kept it (e.g. US tax on a US dividend); Belgian (roerende voorheffing) when the country is BE.
_Avoid_: Source tax, dividend tax

**Payment in Lieu**:
A payment made instead of a dividend, for a CFD or a lent or shorted share. IBKR reports it apart from dividends, and the Year Statement keeps it apart.
_Avoid_: Substitute dividend, dividend (on its own)

**TOB**:
The Belgian tax on stock exchange transactions (taks op beursverrichtingen, beurstaks). LYNX withholds it at source on each trade.
_Avoid_: Stamp duty, transaction fee

## Income

**Projected Dividend Income**:
An estimate of the dividends the held Instruments will pay in the next 12 months, before withholding tax, assuming each keeps paying at the rhythm and the last per-share amount of its past payments in the Flex history. IBKR publishes no projection; the app always labels it as an estimate.
_Avoid_: Forecast, expected dividends (on its own), dividend calendar

**Dividend Frequency**:
How often an Instrument pays: monthly, quarterly, semi-annual or annual, inferred from the gaps between its last payments. With only one payment seen it is taken as annual.
_Avoid_: Payout schedule, cadence

**Yield on Current Value**:
An Instrument's Projected Dividend Income over its Position's current market value.
_Avoid_: Dividend yield (that is per share, at the market price), yield on cost

## Trades

**Closed Trade**:
One round trip in one Instrument, from a Position starting at zero until it is back at zero. Partial closes and additions stay in the same Closed Trade. Legs opened together in one Combo form a single Closed Trade. An Option that expires closes on its expiry date. At assignment or exercise the Option's Closed Trade ends, and the resulting Stock Position starts a new one at that day's market price (unlike IBKR's statements, where the premium adjusts the Stock's cost basis). It counts in the period in which it closed.
_Avoid_: Trade (for a single execution), round trip, lot

**Execution**:
A single fill reported by the broker. Several Executions make up a Closed Trade.
_Avoid_: Trade, fill

**Cash Movement**:
A Flex Cash Transaction: a deposit, withdrawal, dividend, withholding tax, interest or fee, in its own currency. Trades and their commissions are not Cash Movements.
_Avoid_: Cash flow, transfer, payment

**Trade Return**:
A Closed Trade's realized P&L, net of commissions, as a percentage of: the amount paid to open (Stocks, ETFs), the premium paid (bought Options), the premium received (sold single-Leg Options) or the Max Loss at opening (Defined Risk Combos).
_Avoid_: ROI, yield

**Win Rate**:
The share of Closed Trades with a realized P&L above €0 after commissions.
_Avoid_: Hit rate, success rate

## Ideas

**Trade Idea**:
A saved intention to buy an Instrument, or to sell or reduce an existing Position, with the user's own reason and the Evidence behind it. It is Draft, Ready, Ordered, Dropped or Expired; it becomes Ordered when an order placed from it reaches IBKR, and the Order Journal links the two. It never opens a short.
_Avoid_: Signal, recommendation, setup, trade plan, wizard

**Research Checklist**:
The fixed steps that gather Evidence for a Trade Idea: upcoming results, market context, technicals, Analyst Views and news. All of it comes from IBKR, except that free headline providers such as Finnhub, and the Belgian and Dutch regulators' registers of company announcements, add news, and Results Dates come from the user, Finnhub or Global Earnings API (ADR 0004). News and Analyst Views are headlines only, each with its provider and time. It lays out facts and gives no verdict or score.
_Avoid_: Wizard, analysis, screen

**Results Date**:
The day a company next publishes its quarterly, half-yearly or annual results. It is entered by the user from the company's own calendar, or expected: a provider's date that the company may not have confirmed. An entered date goes first. ETFs have none.
_Avoid_: Earnings call, reporting date, event

**Followed Stock**:
A Stock the user added to Upcoming results without holding it or having a Trade Idea for it. Only its Results Date is shown, no price.
_Avoid_: Watchlist (that shows prices), favourite

**Evidence**:
The facts a Research Checklist gathered, each with its source and time, frozen when the Trade Idea is saved. Refreshing makes a new version and keeps the old one.
_Avoid_: Data, analysis, snapshot

**Screener**:
A preset IBKR market scan on one market, such as top gainers or new 52-week highs, used as a way into a new Trade Idea. It lists what the scan returns and ranks nothing itself.
_Avoid_: Scanner (that is IBKR's tool), stock picker, signals

**Stop Level**:
The price at which the user plans to give up on a buy Trade Idea. Required for buys. It is a level, not an order.
_Avoid_: Stop-loss (that is an order type), exit

**Target Level**:
The price at which the user plans to take profit on a buy Trade Idea. It is a level, not an order.
_Avoid_: Take-profit, price target (that is an analyst's view)

**Entry Drift**:
How far the live price is from a Trade Idea's entry limit price when the idea becomes an order. The Order Ticket flags it above a threshold, 2% unless `ideaEntryDriftPercent` in `orders.properties` says otherwise.
_Avoid_: Slippage (that is about fills), price change

**Planned Risk**:
What a buy Trade Idea would lose between its entry limit price and its Stop Level, in the Base Currency. It can be used to size the order.
_Avoid_: Risk (on its own), Max Loss (that assumes a full adverse move)

**Analyst View**:
A third party's published action on an Instrument, such as an upgrade, a downgrade or a price target change, as reported in IBKR's Briefing.com Analyst Actions headlines. Always shown with its source, never as the app's own forecast.
_Avoid_: Forecast, rating (on its own), consensus, recommendation

## Alerts

**Alert**:
A condition on an Instrument (price above or below a level, or an Option within N days of expiry) that notifies the user once it is met. It is watching, notified, waiting to re-arm, snoozed, ended or off.
_Avoid_: Notification (that is what an Alert sends), alarm, trigger

**Re-arm Gap**:
How far the price must move back past an Alert's level, as a percentage, before a repeating Alert watches again. It stops one wobble around the level from notifying over and over.
_Avoid_: Hysteresis (in the interface), cooldown, buffer

**Snooze**:
Pausing an Alert until a later day. When the snooze ends, the Alert notifies again if its condition still holds.
_Avoid_: Mute, pause
