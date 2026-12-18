package trading.backend.ib;

import java.util.List;
import java.util.Map;

/**
 * The Account as the app sees it: totals, cash, Positions and open orders, in app-level
 * terms rather than IBKR's callbacks. Amounts are in the Base Currency unless a field says
 * otherwise. A null means IBKR has not reported the value (yet), never zero.
 *
 * @param updatedAt     IBKR's own "account time" (HH:mm), when it last sent account values
 * @param exchangeRates Base Currency per unit of each currency, as IBKR reports them
 * @param openOrders    null when IBKR did not list them in time
 */
public record PortfolioSnapshot(
        String accountId,
        String baseCurrency,
        String updatedAt,
        Totals totals,
        Map<String, Double> exchangeRates,
        List<Cash> cash,
        List<Position> positions,
        List<OpenOrder> openOrders) {

    /**
     * @param cash      the cash balance over all currencies
     * @param dailyPnl  from IBKR's account P&L subscription
     */
    public record Totals(
            Double netLiquidation,
            Double cash,
            Double unrealizedPnl,
            Double dailyPnl,
            Double buyingPower,
            Double availableFunds) {}

    /** One currency's cash. `balance` is in that currency. */
    public record Cash(String currency, double balance, Double exchangeRate) {}

    /**
     * One Position. Prices and amounts are in the Position's own currency.
     *
     * @param secType      IBKR's security type: STK, OPT, CFD, ...
     * @param stockType    for STK only: IBKR's stock type (ETF, COMMON, ADR, ...); null until known
     * @param averagePrice per share or unit, like the market price (IBKR's average cost
     *                     divided by the multiplier)
     * @param dailyPnl     from IBKR's per-Position P&L subscription
     * @param marketData   which kind of market data IBKR is sending for the Greeks and the
     *                     market state: live, frozen, delayed or delayed-frozen. Frozen means
     *                     the market is closed and values are from the last close.
     * @param marketDataNote IBKR's reason when market data is not available, if any
     */
    public record Position(
            int conid,
            String symbol,
            String localSymbol,
            String secType,
            String stockType,
            String currency,
            String exchange,
            double quantity,
            double marketPrice,
            double marketValue,
            double averagePrice,
            double multiplier,
            double unrealizedPnl,
            Double dailyPnl,
            Option option,
            String marketData,
            String marketDataNote) {}

    /**
     * An Option's contract and Greeks. Greeks are null until IBKR's option model has
     * reported them, which needs market data.
     *
     * @param expiry            YYYYMMDD
     * @param right             C or P
     * @param impliedVolatility a fraction (0.25 = 25%)
     */
    public record Option(
            String underlying,
            String expiry,
            String right,
            double strike,
            Double delta,
            Double gamma,
            Double theta,
            Double vega,
            Double impliedVolatility) {}

    /** An order that is still working at IBKR. `limitPrice` is null for orders without one. */
    public record OpenOrder(
            long permId,
            String symbol,
            String side,
            String type,
            String status,
            double quantity,
            double filled,
            Double limitPrice,
            String timeInForce) {}
}
