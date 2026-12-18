package trading.backend.orders;

import com.fasterxml.jackson.annotation.JsonIgnore;

/**
 * An order still working at IBKR, from any client, as reqAllOpenOrders lists it. The guards
 * count working sells against what the Account holds, so two orders can't together sell
 * more than one Position.
 *
 * @param orderId   IBKR's order id; only orders this backend placed can be cancelled by it
 * @param clientId  the API client that placed it (0 for TWS itself)
 * @param orderRef  the Order Journal id, for orders this app placed
 * @param secType   STK, OPT, BAG, ...
 * @param symbol    the Stock's symbol, or an Option's Underlying symbol
 * @param right     C or P for Options, else null
 * @param remaining quantity not filled yet
 * @param limitPrice null for orders without one
 */
public record WorkingOrder(
        int orderId,
        long permId,
        int clientId,
        String orderRef,
        int conId,
        String secType,
        String symbol,
        String localSymbol,
        String currency,
        String right,
        double strike,
        double multiplier,
        String action,
        String orderType,
        double quantity,
        double remaining,
        Double limitPrice,
        String timeInForce,
        String status) {

    @JsonIgnore
    public boolean sells() {
        return "SELL".equals(action);
    }
}
