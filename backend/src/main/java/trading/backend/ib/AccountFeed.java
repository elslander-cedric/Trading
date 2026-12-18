package trading.backend.ib;

import com.ib.client.Contract;
import com.ib.client.ContractDetails;
import com.ib.client.Decimal;
import com.ib.client.EClientSocket;
import com.ib.client.Order;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * The Account's totals, cash, Positions and open orders, kept up to date by IBKR's
 * subscriptions and read with {@link #snapshot(String)}. Part of the allow-list: it gets
 * the EClientSocket from {@link IbRequests} and sends only these read-only requests:
 *
 * <ul>
 *   <li>reqAccountUpdates: account values (Net Liquidation Value, cash and exchange rates
 *       per currency, unrealized P&L, buying power) and each Position with its market
 *       price, market value, average cost and unrealized P&L. It is the one request that
 *       gives Positions with their value; reqPositions gives only quantity and cost.</li>
 *   <li>reqPnL and reqPnLSingle: Daily P&L for the Account and each Position, which
 *       account updates do not include.</li>
 *   <li>reqMktData, streaming, per Position: the Greeks of Options (IBKR's option model)
 *       and whether data is live, frozen (market closed) or delayed. Never a snapshot with
 *       the regulatory flag, which IBKR charges for.</li>
 *   <li>reqContractDetails, once per Stock: its stock type, which tells ETFs apart.</li>
 *   <li>reqAllOpenOrders: lists open orders; it sends or changes nothing.</li>
 * </ul>
 *
 * Subscriptions start on the first snapshot and last until IB Gateway disconnects, so
 * the app's 15-second refresh reads what IBKR has pushed instead of asking again.
 */
public final class AccountFeed {

    private static final Logger log = LoggerFactory.getLogger(AccountFeed.class);
    private static final long LOAD_TIMEOUT_SECONDS = 10;
    private static final long ORDERS_TIMEOUT_SECONDS = 5;
    /** After the first download, give Daily P&L and Greeks a moment to arrive. */
    private static final long SETTLE_MILLIS = 2_000;
    /** IBKR's "delayed-frozen": live data when subscribed, else the last close or delayed. */
    private static final int MARKET_DATA_TYPE = 4;
    /**
     * 10167 "Displaying delayed market data" and 10090 "Part of requested market data is
     * not subscribed": notices that delayed data follows, which the market data type already says.
     */
    private static final Set<Integer> DELAYED_NOTICES = Set.of(10167, 10090);
    /** Request ids of their own, apart from those of other requests. */
    private static final int FIRST_ID = 100_000;
    private static final Set<String> FINISHED_ORDERS = Set.of("Filled", "Cancelled", "Inactive", "ApiCancelled");

    private final EClientSocket client;
    private final AccountBook book = new AccountBook();
    private int nextId = FIRST_ID;
    private String account;
    private CompletableFuture<Void> loaded;
    private int pnlId = -1;
    private final Map<Integer, Integer> pnlIds = new HashMap<>();
    private final Map<Integer, Integer> tickerIds = new HashMap<>();
    private final Map<Integer, Integer> detailIds = new HashMap<>();
    private CompletableFuture<List<PortfolioSnapshot.OpenOrder>> pendingOrders;
    private final Map<Long, PortfolioSnapshot.OpenOrder> collectedOrders = new LinkedHashMap<>();

    AccountFeed(EClientSocket client) {
        this.client = client;
    }

    /** The Account as IBKR last reported it. The first call subscribes and waits for the download. */
    public synchronized CompletableFuture<PortfolioSnapshot> snapshot(String accountId) {
        if (!client.isConnected()) return CompletableFuture.failedFuture(new IllegalStateException("IB Gateway is not connected."));
        if (accountId == null) return CompletableFuture.failedFuture(new IllegalStateException("IB Gateway has not named the Account yet."));
        if (!accountId.equals(account)) subscribe(accountId);
        var orders = openOrders().exceptionally(e -> {
            log.warn("Open orders did not arrive: {}", e.toString());
            return null;
        });
        return loaded.thenCombine(orders, (ready, list) -> {
            synchronized (this) {
                return book.snapshot(accountId, list);
            }
        });
    }

    private void subscribe(String accountId) {
        if (account != null) unsubscribe();
        account = accountId;
        loaded = new CompletableFuture<Void>().orTimeout(LOAD_TIMEOUT_SECONDS, TimeUnit.SECONDS);
        client.reqMarketDataType(MARKET_DATA_TYPE);
        client.reqAccountUpdates(true, accountId);
        pnlId = nextId++;
        client.reqPnL(pnlId, accountId, "");
    }

    private void unsubscribe() {
        client.reqAccountUpdates(false, account);
        if (pnlId >= 0) client.cancelPnL(pnlId);
        pnlIds.keySet().forEach(client::cancelPnLSingle);
        tickerIds.keySet().forEach(client::cancelMktData);
        reset();
    }

    private CompletableFuture<List<PortfolioSnapshot.OpenOrder>> openOrders() {
        if (pendingOrders == null || pendingOrders.isDone()) {
            collectedOrders.clear();
            pendingOrders = new CompletableFuture<List<PortfolioSnapshot.OpenOrder>>().orTimeout(ORDERS_TIMEOUT_SECONDS, TimeUnit.SECONDS);
            client.reqAllOpenOrders();
        }
        return pendingOrders;
    }

    /** Starts the per-Position subscriptions for a Position that just appeared. */
    private void watch(Contract held) {
        int conid = held.conid();
        int pnl = nextId++;
        pnlIds.put(pnl, conid);
        client.reqPnLSingle(pnl, account, "", conid);

        var contract = new Contract();
        contract.conid(conid);
        contract.exchange("SMART");
        int ticker = nextId++;
        tickerIds.put(ticker, conid);
        client.reqMktData(ticker, contract, "", false, false, List.of());

        if ("STK".equals(held.getSecType()) && !book.knowsStockType(conid)) {
            int details = nextId++;
            detailIds.put(details, conid);
            client.reqContractDetails(details, contract);
        }
    }

    private void unwatch(int conid) {
        remove(pnlIds, conid).forEach(client::cancelPnLSingle);
        remove(tickerIds, conid).forEach(client::cancelMktData);
    }

    private static List<Integer> remove(Map<Integer, Integer> ids, int conid) {
        var gone = ids.entrySet().stream().filter(e -> e.getValue() == conid).map(Map.Entry::getKey).toList();
        gone.forEach(ids::remove);
        return gone;
    }

    private void reset() {
        account = null;
        pnlId = -1;
        pnlIds.clear();
        tickerIds.clear();
        detailIds.clear();
        book.clear();
    }

    // --- Callbacks from IbConnection's wrapper ---

    synchronized void onAccountValue(String key, String value, String currency, String accountName) {
        if (accountName != null && accountName.equals(account)) book.accountValue(key, value, currency);
    }

    synchronized void onPortfolio(Contract contract, Decimal position, double marketPrice, double marketValue,
            double averageCost, double unrealizedPnl, String accountName) {
        if (accountName == null || !accountName.equals(account)) return;
        switch (book.portfolio(contract, toDouble(position), marketPrice, marketValue, averageCost, unrealizedPnl)) {
            case OPENED -> watch(contract);
            case CLOSED -> unwatch(contract.conid());
            case UPDATED -> { }
        }
    }

    synchronized void onAccountTime(String time) {
        book.accountTime(time);
    }

    synchronized void onAccountDownloadEnd(String accountName) {
        var ready = loaded;
        if (ready == null || ready.isDone() || !accountName.equals(account)) return;
        CompletableFuture.delayedExecutor(SETTLE_MILLIS, TimeUnit.MILLISECONDS).execute(() -> ready.complete(null));
    }

    synchronized void onPnl(int reqId, double dailyPnl) {
        if (reqId == pnlId) book.accountPnl(dailyPnl);
    }

    synchronized void onPnlSingle(int reqId, double dailyPnl, double value) {
        var conid = pnlIds.get(reqId);
        if (conid != null) book.positionPnl(conid, dailyPnl, value);
    }

    synchronized void onOptionComputation(int tickerId, int field, double impliedVol, double delta, double gamma, double vega, double theta) {
        var conid = tickerIds.get(tickerId);
        if (conid != null) book.optionComputation(conid, field, impliedVol, delta, gamma, vega, theta);
    }

    synchronized void onMarketDataType(int tickerId, int type) {
        var conid = tickerIds.get(tickerId);
        if (conid != null) book.marketDataType(conid, type);
    }

    synchronized void onContractDetails(int reqId, ContractDetails details) {
        var conid = detailIds.get(reqId);
        if (conid != null) book.stockType(conid, details.stockType());
    }

    synchronized void onContractDetailsEnd(int reqId) {
        var conid = detailIds.remove(reqId);
        if (conid != null && !book.knowsStockType(conid)) book.stockType(conid, null);
    }

    synchronized void onOpenOrder(Contract contract, Order order, String status) {
        if (pendingOrders == null || pendingOrders.isDone()) return;
        if (FINISHED_ORDERS.contains(status)) {
            collectedOrders.remove(order.permId());
            return;
        }
        var limit = AccountBook.known(order.lmtPrice());
        collectedOrders.put(order.permId(), new PortfolioSnapshot.OpenOrder(
                order.permId(),
                contract.localSymbol() == null || contract.localSymbol().isBlank() ? contract.symbol() : contract.localSymbol(),
                order.getAction(),
                order.getOrderType(),
                status,
                toDouble(order.totalQuantity()),
                toDouble(order.filledQuantity()),
                limit == null || limit == 0 ? null : limit,
                order.getTif()));
    }

    synchronized void onOpenOrderEnd() {
        if (pendingOrders != null) pendingOrders.complete(List.copyOf(collectedOrders.values()));
    }

    /** Takes IBKR's errors about this feed's requests. Returns false for anyone else's. */
    synchronized boolean onError(int id, int code, String message) {
        var ticker = tickerIds.get(id);
        if (ticker != null) {
            if (!DELAYED_NOTICES.contains(code)) book.marketDataNote(ticker, message);
            return true;
        }
        var details = detailIds.remove(id);
        if (details != null) {
            book.stockType(details, null);
            log.warn("No contract details for {}: {} {}", details, code, message);
            return true;
        }
        if (id == pnlId || pnlIds.containsKey(id)) {
            log.warn("P&L request {} failed: {} {}", id, code, message);
            return true;
        }
        return false;
    }

    synchronized void onDisconnected() {
        var gone = new IllegalStateException("IB Gateway disconnected.");
        if (loaded != null) loaded.completeExceptionally(gone);
        if (pendingOrders != null) pendingOrders.completeExceptionally(gone);
        reset();
    }

    private static double toDouble(Decimal d) {
        return d == null || !d.isValid() ? 0 : d.value().doubleValue();
    }
}
