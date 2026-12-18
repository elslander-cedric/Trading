package trading.backend.orders;

/** What IBKR reports about orders after they are sent, from IbOrders' callbacks. */
public interface OrderEvents {

    /** IBKR's orderStatus callback. Amounts are per share or contract (per unit for a Combo). */
    record Status(int orderId, long permId, String status, double filled, double remaining, Double avgFillPrice, Double lastFillPrice, String whyHeld) {}

    /** One Execution (IBKR's execDetails). `time` is IBKR's, e.g. "20261218 15:30:01 Europe/Brussels". */
    record Execution(int orderId, String orderRef, String execId, String time, int conId, String label, String side, double shares,
            double price, double cumulativeQuantity, double averagePrice, String exchange) {}

    /** The commission IBKR charged for one Execution. */
    record Commission(String execId, Double commission, String currency, Double realizedPnl) {}

    /** IBKR's openOrder callback for an order that is not a What-if Check. */
    void onOpenOrder(int orderId, String orderRef, long permId, int clientId);

    void onStatus(Status status);

    void onExecution(Execution execution);

    void onCommission(Commission commission);

    /** An IBKR error or warning about one placed order, such as 201 (rejected) or 202 (cancelled). */
    void onOrderError(int orderId, int code, String message);
}
