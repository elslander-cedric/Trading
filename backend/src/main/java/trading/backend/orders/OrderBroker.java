package trading.backend.orders;

import java.util.List;
import java.util.concurrent.CompletableFuture;
import trading.backend.ib.PortfolioSnapshot;

/**
 * What the order engine needs from IB Gateway. The backend's implementation sends order
 * requests only through IbOrders, the allow-list's order part; tests use a fake.
 */
public interface OrderBroker {

    /** The Account IB Gateway is logged in to, or null when it isn't connected or hasn't said. */
    String accountId();

    /** The API client id this backend connects with; it can only cancel its own orders. */
    int clientId();

    CompletableFuture<PortfolioSnapshot> account(String accountId);

    /**
     * Units of `to` per unit of `from`, for a currency the Account reports no rate for (IBKR
     * sends rates only for currencies the Account holds). Null when IBKR has no price.
     */
    CompletableFuture<Double> exchangeRate(String from, String to);

    /** The contracts with these ids, in the same order. Fails when IBKR doesn't know one. */
    CompletableFuture<List<ContractInfo>> contracts(List<Integer> conIds);

    /** Every order still working at IBKR, from any client. */
    CompletableFuture<List<WorkingOrder>> openOrders();

    /** IBKR's What-if Check: the order is evaluated, never transmitted. */
    CompletableFuture<WhatIf> whatIf(OrderTicket ticket, List<ContractInfo> contracts, String account);

    /** Transmits the order and returns IBKR's order id. `orderRef` is the Order Journal id. */
    int place(OrderTicket ticket, List<ContractInfo> contracts, String account, String orderRef);

    void cancel(int orderId);

    /** Where order status changes, Executions and order errors go. */
    void listen(OrderEvents events);
}
