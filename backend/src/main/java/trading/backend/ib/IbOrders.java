package trading.backend.ib;

import com.ib.client.ComboLeg;
import com.ib.client.Contract;
import com.ib.client.ContractDetails;
import com.ib.client.Decimal;
import com.ib.client.EClientSocket;
import com.ib.client.Execution;
import com.ib.client.Order;
import com.ib.client.OrderCancel;
import com.ib.client.OrderState;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import trading.backend.orders.ContractInfo;
import trading.backend.orders.OrderEvents;
import trading.backend.orders.OrderTicket;
import trading.backend.orders.WhatIf;
import trading.backend.orders.WorkingOrder;

/**
 * The allow-list's order part (stage 2, ADR 0006): the only class that can place or cancel
 * an order. {@link IbRequests}, {@link AccountFeed} and {@link IbMarketData} have no order
 * calls. The guards live in the order engine; this class only refuses, as a last check,
 * anything that is not a limit order.
 *
 * <ul>
 *   <li>whatIf: placeOrder with whatIf=true. IBKR evaluates the order and answers with its
 *       margin and commission impact; nothing is transmitted.</li>
 *   <li>placeOrder: transmits a limit order.</li>
 *   <li>cancelOrder: cancels an order this client placed.</li>
 *   <li>openOrders: reqAllOpenOrders, every working order from any client.</li>
 *   <li>contracts: reqContractDetails for the order's contracts, read-only.</li>
 * </ul>
 *
 * Order status, open order and Execution callbacks go to the {@link OrderEvents} listener.
 */
public final class IbOrders {

    private static final Logger log = LoggerFactory.getLogger(IbOrders.class);
    private static final long TIMEOUT_SECONDS = 10;
    /** Request ids for contract details, apart from order ids and other requests. */
    private static final int FIRST_DETAILS_ID = 8_000_000;
    /**
     * Order warnings, not failures: 399 (order message, e.g. outside trading hours), 2109
     * (outside regular trading hours ignored) and 10349 (time in force changed by a preset).
     */
    static final Set<Integer> WARNINGS = Set.of(399, 2109, 10349);
    private static final Set<String> FINISHED = Set.of("Filled", "Cancelled", "Inactive", "ApiCancelled");

    private final EClientSocket client;
    private volatile OrderEvents listener;
    private int nextOrderId = -1;
    private int nextDetailsId = FIRST_DETAILS_ID;
    private final Map<Integer, CompletableFuture<WhatIf>> whatIfs = new ConcurrentHashMap<>();
    /** A What-if answer without figures yet, kept for its warning. */
    private final Map<Integer, WhatIf> whatIfPartial = new ConcurrentHashMap<>();
    private final Map<Integer, List<ContractDetails>> detailItems = new ConcurrentHashMap<>();
    private final Map<Integer, CompletableFuture<List<ContractDetails>>> detailRequests = new ConcurrentHashMap<>();
    private final Map<Integer, ContractInfo> contractCache = new ConcurrentHashMap<>();
    private CompletableFuture<List<WorkingOrder>> pendingOpen;
    private final Map<Long, WorkingOrder> collectedOpen = new LinkedHashMap<>();
    private final Set<Integer> placed = ConcurrentHashMap.newKeySet();

    IbOrders(EClientSocket client) {
        this.client = client;
    }

    public void listen(OrderEvents events) {
        this.listener = events;
    }

    /** The contracts with these ids, in the same order. Fails when IBKR knows one of them not. */
    public CompletableFuture<List<ContractInfo>> contracts(List<Integer> conIds) {
        var lookups = conIds.stream().map(this::contract).toList();
        return CompletableFuture.allOf(lookups.toArray(CompletableFuture[]::new)).thenApply(x -> lookups.stream().map(CompletableFuture::join).toList());
    }

    private CompletableFuture<ContractInfo> contract(int conId) {
        var cached = contractCache.get(conId);
        if (cached != null) return CompletableFuture.completedFuture(cached);
        CompletableFuture<List<ContractDetails>> future;
        synchronized (this) {
            if (!client.isConnected()) return notConnected();
            int id = nextDetailsId++;
            future = new CompletableFuture<List<ContractDetails>>().orTimeout(TIMEOUT_SECONDS, TimeUnit.SECONDS);
            detailItems.put(id, new ArrayList<>());
            detailRequests.put(id, future);
            future.whenComplete((v, e) -> {
                detailItems.remove(id);
                detailRequests.remove(id);
            });
            var c = new Contract();
            c.conid(conId);
            client.reqContractDetails(id, c);
        }
        return future.thenApply(list -> {
            var d = list.stream().filter(x -> "SMART".equals(x.contract().exchange())).findFirst().orElse(list.isEmpty() ? null : list.get(0));
            if (d == null) throw new IllegalArgumentException("IBKR knows no contract " + conId + ".");
            var info = infoOf(d);
            contractCache.put(conId, info);
            return info;
        });
    }

    static ContractInfo infoOf(ContractDetails d) {
        var c = d.contract();
        double multiplier = 1;
        try {
            if (c.multiplier() != null && !c.multiplier().isBlank()) multiplier = Double.parseDouble(c.multiplier());
        } catch (NumberFormatException e) {
            multiplier = 1;
        }
        String expiry = c.lastTradeDateOrContractMonth();
        boolean option = "OPT".equals(c.getSecType());
        return new ContractInfo(c.conid(), c.getSecType(), c.symbol(), c.localSymbol(), c.currency(),
                c.exchange() == null || c.exchange().isBlank() ? "SMART" : c.exchange(), multiplier,
                option ? c.getRight() : null, option ? c.strike() : 0,
                option && expiry != null ? expiry.substring(0, Math.min(8, expiry.length())) : null, d.underConid(), c.tradingClass());
    }

    /** IBKR's What-if Check: placeOrder with whatIf=true, which is never transmitted. */
    public CompletableFuture<WhatIf> whatIf(OrderTicket ticket, List<ContractInfo> contracts, String account) {
        int id;
        Contract contract;
        Order order;
        try {
            contract = contractOf(ticket, contracts);
            order = orderOf(ticket, account, null);
        } catch (RuntimeException e) {
            return CompletableFuture.failedFuture(e);
        }
        order.whatIf(true);
        var future = new CompletableFuture<WhatIf>();
        synchronized (this) {
            if (!client.isConnected()) return notConnected();
            if (nextOrderId < 0) return CompletableFuture.failedFuture(new IllegalStateException("IB Gateway has not given an order id yet."));
            id = nextOrderId++;
            whatIfs.put(id, future);
            future.whenComplete((v, e) -> {
                whatIfs.remove(id);
                whatIfPartial.remove(id);
            });
            // Without figures in time, the answer without them is still IBKR's answer.
            CompletableFuture.delayedExecutor(TIMEOUT_SECONDS, TimeUnit.SECONDS).execute(() -> {
                var partial = whatIfPartial.get(id);
                if (partial != null) future.complete(partial);
                else future.completeExceptionally(new java.util.concurrent.TimeoutException());
            });
            client.placeOrder(id, contract, order);
        }
        return future;
    }

    /** Transmits a limit order. Returns IBKR's order id. `orderRef` is the Order Journal id. */
    public synchronized int placeOrder(OrderTicket ticket, List<ContractInfo> contracts, String account, String orderRef) {
        if (!client.isConnected()) throw new IllegalStateException("IB Gateway is not connected.");
        if (nextOrderId < 0) throw new IllegalStateException("IB Gateway has not given an order id yet.");
        var contract = contractOf(ticket, contracts);
        var order = orderOf(ticket, account, orderRef);
        int id = nextOrderId++;
        placed.add(id);
        client.placeOrder(id, contract, order);
        return id;
    }

    /** Cancels an order this client placed. */
    public synchronized void cancelOrder(int orderId) {
        if (!client.isConnected()) throw new IllegalStateException("IB Gateway is not connected.");
        client.cancelOrder(orderId, new OrderCancel());
    }

    /** Every working order, from any client (reqAllOpenOrders). It sends or changes nothing. */
    public synchronized CompletableFuture<List<WorkingOrder>> openOrders() {
        if (!client.isConnected()) return notConnected();
        if (pendingOpen == null || pendingOpen.isDone()) {
            collectedOpen.clear();
            pendingOpen = new CompletableFuture<List<WorkingOrder>>().orTimeout(TIMEOUT_SECONDS, TimeUnit.SECONDS);
            client.reqAllOpenOrders();
        }
        return pendingOpen;
    }

    // --- Building IBKR's contract and order ---

    static Contract contractOf(OrderTicket t, List<ContractInfo> contracts) {
        var c = new Contract();
        if (!t.isCombo()) {
            var info = contracts.get(0);
            c.conid(info.conId());
            c.exchange("SMART");
            c.currency(info.currency());
            return c;
        }
        var first = contracts.get(0);
        c.symbol(first.symbol());
        c.secType("BAG");
        c.currency(first.currency());
        c.exchange("SMART");
        var legs = new ArrayList<ComboLeg>();
        for (var leg : t.legs()) {
            var l = new ComboLeg();
            l.conid(leg.conId());
            l.ratio(leg.ratio());
            l.action(leg.action());
            l.exchange("SMART");
            legs.add(l);
        }
        c.comboLegs(legs);
        return c;
    }

    /** A limit order, and nothing else: the last check before IBKR. */
    static Order orderOf(OrderTicket t, String account, String orderRef) {
        if (!"LMT".equals(t.orderType()) || t.limitPrice() == null || !Double.isFinite(t.limitPrice())) {
            throw new IllegalArgumentException("Only limit orders with a limit price can be sent.");
        }
        var o = new Order();
        o.action(t.action());
        o.totalQuantity(Decimal.get(t.quantity()));
        o.orderType("LMT");
        o.lmtPrice(t.limitPrice());
        o.tif(t.timeInForce());
        o.account(account);
        o.outsideRth(false);
        o.transmit(true);
        if (orderRef != null) o.orderRef(orderRef);
        return o;
    }

    // --- Callbacks from IbConnection's wrapper ---

    synchronized void onNextValidId(int orderId) {
        nextOrderId = Math.max(nextOrderId, orderId);
    }

    void onContractDetails(int id, ContractDetails d) {
        var items = detailItems.get(id);
        if (items != null) items.add(d);
    }

    void onContractDetailsEnd(int id) {
        var f = detailRequests.get(id);
        var items = detailItems.get(id);
        if (f != null) f.complete(items == null ? List.of() : List.copyOf(items));
    }

    void onOpenOrder(int orderId, Contract contract, Order order, OrderState state) {
        if (order.whatIf()) {
            // IBKR may answer twice: first a warning alone, then the margin and commission.
            var f = whatIfs.get(orderId);
            if (f == null) return;
            var answer = whatIfOf(state);
            var earlier = whatIfPartial.get(orderId);
            if (earlier != null && answer.warning() == null) answer = withWarning(answer, earlier.warning());
            if (hasFigures(answer)) f.complete(answer);
            else whatIfPartial.put(orderId, answer);
            return;
        }
        var l = listener;
        if (l != null) l.onOpenOrder(orderId, order.orderRef(), order.permId(), order.clientId());
        synchronized (this) {
            if (pendingOpen == null || pendingOpen.isDone()) return;
            if (FINISHED.contains(state.getStatus())) {
                collectedOpen.remove(order.permId());
                return;
            }
            double total = toDouble(order.totalQuantity());
            double filled = toDouble(order.filledQuantity());
            double multiplier = 1;
            try {
                if (contract.multiplier() != null && !contract.multiplier().isBlank()) multiplier = Double.parseDouble(contract.multiplier());
            } catch (NumberFormatException e) {
                multiplier = 1;
            }
            var limit = AccountBook.known(order.lmtPrice());
            collectedOpen.put(order.permId(), new WorkingOrder(orderId, order.permId(), order.clientId(), order.orderRef(), contract.conid(),
                    contract.getSecType(), contract.symbol(), contract.localSymbol(), contract.currency(),
                    "OPT".equals(contract.getSecType()) ? contract.getRight() : null, contract.strike(), multiplier,
                    order.getAction(), order.getOrderType(), total, Math.max(0, total - filled),
                    limit == null || limit == 0 ? null : limit, order.getTif(), state.getStatus()));
        }
    }

    synchronized void onOpenOrderEnd() {
        if (pendingOpen != null) pendingOpen.complete(List.copyOf(collectedOpen.values()));
    }

    void onOrderStatus(int orderId, String status, Decimal filled, Decimal remaining, double avgFillPrice, long permId,
            double lastFillPrice, String whyHeld) {
        var l = listener;
        if (l == null || whatIfs.containsKey(orderId)) return;
        l.onStatus(new OrderEvents.Status(orderId, permId, status, toDouble(filled), toDouble(remaining),
                AccountBook.known(avgFillPrice), AccountBook.known(lastFillPrice), whyHeld));
    }

    void onExecution(Contract contract, Execution e) {
        var l = listener;
        if (l == null || "BAG".equals(contract.getSecType())) {
            // A Combo reports one Execution per Leg as well; those are the ones recorded.
            return;
        }
        l.onExecution(new OrderEvents.Execution(e.orderId(), e.orderRef(), e.execId(), e.time(), contract.conid(),
                contract.localSymbol() == null || contract.localSymbol().isBlank() ? contract.symbol() : contract.localSymbol(),
                e.side(), toDouble(e.shares()), e.price(), toDouble(e.cumQty()), e.avgPrice(), e.exchange()));
    }

    void onCommission(String execId, double commission, String currency, double realizedPnl) {
        var l = listener;
        if (l != null) l.onCommission(new OrderEvents.Commission(execId, AccountBook.known(commission), currency, AccountBook.known(realizedPnl)));
    }

    /** Takes IBKR's errors about orders and their lookups. Returns false for anyone else's. */
    boolean onError(int id, int code, String message) {
        var f = whatIfs.get(id);
        if (f != null) {
            if (WARNINGS.contains(code)) {
                log.info("What-if Check {}: IBKR warning {}: {}", id, code, message);
            } else {
                f.completeExceptionally(new IllegalStateException("IBKR error " + code + ": " + message));
            }
            return true;
        }
        var d = detailRequests.get(id);
        if (d != null) {
            if (code == 200) d.complete(List.of());
            else d.completeExceptionally(new IllegalStateException("IBKR error " + code + ": " + message));
            return true;
        }
        if (placed.contains(id)) {
            log.info("IBKR {} on order {}: {}", code, id, message);
            var l = listener;
            if (l != null) l.onOrderError(id, code, message);
            return true;
        }
        return false;
    }

    synchronized void onDisconnected() {
        nextOrderId = -1;
        var gone = new IllegalStateException("IB Gateway disconnected.");
        for (var f : List.copyOf(whatIfs.values())) f.completeExceptionally(gone);
        for (var f : List.copyOf(detailRequests.values())) f.completeExceptionally(gone);
        if (pendingOpen != null) pendingOpen.completeExceptionally(gone);
    }

    static WhatIf whatIfOf(OrderState s) {
        return new WhatIf(s.getStatus(), number(s.initMarginChange()), number(s.maintMarginChange()), number(s.equityWithLoanChange()),
                number(s.initMarginAfter()), number(s.maintMarginAfter()), blankToNull(s.marginCurrency()),
                AccountBook.known(s.commissionAndFees()), AccountBook.known(s.minCommissionAndFees()), AccountBook.known(s.maxCommissionAndFees()),
                blankToNull(s.commissionAndFeesCurrency()), s.warningText() == null || s.warningText().isBlank() ? null : s.warningText());
    }

    static boolean hasFigures(WhatIf w) {
        return w.initMarginChange() != null || w.maintMarginChange() != null || w.commission() != null;
    }

    static WhatIf withWarning(WhatIf w, String warning) {
        return new WhatIf(w.status(), w.initMarginChange(), w.maintMarginChange(), w.equityWithLoanChange(), w.initMarginAfter(), w.maintMarginAfter(),
                w.marginCurrency(), w.commission(), w.minCommission(), w.maxCommission(), w.commissionCurrency(), warning);
    }

    /** IBKR's margin fields are strings; Double.MAX_VALUE or blank means "not given". */
    static Double number(String v) {
        if (v == null || v.isBlank()) return null;
        try {
            return AccountBook.known(Double.parseDouble(v.trim()));
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private static String blankToNull(String v) {
        return v == null || v.isBlank() ? null : v;
    }

    private static double toDouble(Decimal d) {
        return d == null || !d.isValid() ? 0 : d.value().doubleValue();
    }

    private static <T> CompletableFuture<T> notConnected() {
        return CompletableFuture.failedFuture(new IllegalStateException("IB Gateway is not connected."));
    }
}
