package trading.backend.ib;

import com.ib.client.Bar;
import com.ib.client.CommissionAndFeesReport;
import com.ib.client.Contract;
import com.ib.client.ContractDescription;
import com.ib.client.ContractDetails;
import com.ib.client.Decimal;
import com.ib.client.DefaultEWrapper;
import com.ib.client.EClientSocket;
import com.ib.client.EJavaSignal;
import com.ib.client.EReader;
import com.ib.client.Execution;
import com.ib.client.NewsProvider;
import com.ib.client.Order;
import com.ib.client.OrderState;
import com.ib.client.TickAttrib;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.Set;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import trading.backend.Config;
import trading.backend.orders.ContractInfo;
import trading.backend.orders.OrderBroker;
import trading.backend.orders.OrderEvents;
import trading.backend.orders.OrderTicket;
import trading.backend.orders.WhatIf;
import trading.backend.orders.WorkingOrder;

/**
 * The one connection to IB Gateway, through IBKR's official Java client. It connects at
 * start, and again every few seconds while IB Gateway is down or logged out, and reports
 * every status change. Requests go through {@link #requests()} and {@link #marketData()},
 * the read-only allow-list, and orders through {@link #orders()}, its order part.
 */
public final class IbConnection {

    private static final Logger log = LoggerFactory.getLogger(IbConnection.class);
    private static final long RETRY_SECONDS = 5;

    private final Config config;
    private final Consumer<ConnectionStatus> onChange;
    private final EJavaSignal signal = new EJavaSignal();
    private final EClientSocket client;
    private final IbRequests requests;
    private final IbMarketData marketData;
    private final IbOrders orders;
    private final ScheduledExecutorService scheduler = Executors.newSingleThreadScheduledExecutor(r -> {
        var t = new Thread(r, "ib-connect");
        t.setDaemon(true);
        return t;
    });
    private volatile ConnectionStatus status;

    public IbConnection(Config config, Consumer<ConnectionStatus> onChange) {
        this.config = config;
        this.onChange = onChange;
        this.client = new EClientSocket(new Wrapper(), signal);
        this.requests = new IbRequests(client);
        this.marketData = new IbMarketData(client);
        this.orders = new IbOrders(client);
        this.status = ConnectionStatus.initial(config.ibHost(), config.ibPort(), now());
    }

    public ConnectionStatus status() {
        return status;
    }

    public IbRequests requests() {
        return requests;
    }

    public IbMarketData marketData() {
        return marketData;
    }

    /** What the order engine needs: the Account, its contracts and IbOrders' order calls. */
    public OrderBroker orders() {
        return new OrderBroker() {
            @Override
            public String accountId() {
                var s = status;
                return "connected".equals(s.state()) && !s.accounts().isEmpty() ? s.accounts().get(0) : null;
            }

            @Override
            public int clientId() {
                return config.ibClientId();
            }

            @Override
            public CompletableFuture<PortfolioSnapshot> account(String accountId) {
                return requests.account().snapshot(accountId);
            }

            @Override
            public CompletableFuture<Double> exchangeRate(String from, String to) {
                return marketData.exchangeRate(from, to);
            }

            @Override
            public CompletableFuture<List<ContractInfo>> contracts(List<Integer> conIds) {
                return orders.contracts(conIds);
            }

            @Override
            public CompletableFuture<List<WorkingOrder>> openOrders() {
                return orders.openOrders();
            }

            @Override
            public CompletableFuture<WhatIf> whatIf(OrderTicket ticket, List<ContractInfo> contracts, String account) {
                return orders.whatIf(ticket, contracts, account);
            }

            @Override
            public int place(OrderTicket ticket, List<ContractInfo> contracts, String account, String orderRef) {
                return orders.placeOrder(ticket, contracts, account, orderRef);
            }

            @Override
            public void cancel(int orderId) {
                orders.cancelOrder(orderId);
            }

            @Override
            public void listen(OrderEvents events) {
                orders.listen(events);
            }
        };
    }

    public void start() {
        scheduler.scheduleWithFixedDelay(this::ensureConnected, 0, RETRY_SECONDS, TimeUnit.SECONDS);
    }

    public void stop() {
        scheduler.shutdownNow();
        client.eDisconnect();
    }

    private void ensureConnected() {
        if (client.isConnected()) return;
        // Only the first attempt shows "connecting"; retries stay "disconnected" so nothing flickers.
        if (status.message() == null && "disconnected".equals(status.state())) update(status.withState("connecting", now(), null));
        client.eConnect(config.ibHost(), config.ibPort(), config.ibClientId());
        if (!client.isConnected()) {
            update(status.withState("disconnected", now(),
                    "IB Gateway is not reachable on " + config.ibHost() + ":" + config.ibPort() + ". Is it running and logged in?"));
            return;
        }
        var reader = new EReader(client, signal);
        reader.start();
        var pump = new Thread(() -> {
            while (client.isConnected()) {
                signal.waitForSignal();
                try {
                    reader.processMsgs();
                } catch (Exception e) {
                    log.warn("Reading from IB Gateway failed", e);
                }
            }
        }, "ib-messages");
        pump.setDaemon(true);
        pump.start();
    }

    private synchronized void update(ConnectionStatus next) {
        if (next.equals(status)) return;
        status = next;
        log.info("IB Gateway: {}{}", next.state(), next.message() == null ? "" : " (" + next.message() + ")");
        onChange.accept(next);
    }

    private static String now() {
        return Instant.now().toString();
    }

    /** IBKR's callbacks. Only the ones the app uses are overridden. */
    private final class Wrapper extends DefaultEWrapper {

        @Override
        public void nextValidId(int orderId) {
            // IBKR sends this once the API session is ready, and again after reqIds.
            orders.onNextValidId(orderId);
            update(status.withServerVersion(client.serverVersion()).withState("connected", now(), null));
        }

        @Override
        public void managedAccounts(String accountsList) {
            List<String> accounts = Arrays.stream(accountsList.split(",")).map(String::trim).filter(s -> !s.isEmpty()).toList();
            update(status.withAccounts(accounts));
        }

        @Override
        public void currentTime(long time) {
            requests.onCurrentTime(time);
        }

        // Market data for Trade Ideas, handed to IbMarketData. Contract details and the market
        // data type also go to the Account feed; each side ignores request ids it didn't send.

        @Override
        public void symbolSamples(int reqId, ContractDescription[] contractDescriptions) {
            marketData.onSymbolSamples(reqId, contractDescriptions);
        }

        @Override
        public void contractDetails(int reqId, ContractDetails contractDetails) {
            marketData.onContractDetails(reqId, contractDetails);
            orders.onContractDetails(reqId, contractDetails);
            requests.account().onContractDetails(reqId, contractDetails);
        }

        @Override
        public void contractDetailsEnd(int reqId) {
            marketData.onContractDetailsEnd(reqId);
            orders.onContractDetailsEnd(reqId);
            requests.account().onContractDetailsEnd(reqId);
        }

        @Override
        public void tickPrice(int tickerId, int field, double price, TickAttrib attribs) {
            marketData.onTickPrice(tickerId, field, price);
        }

        @Override
        public void marketDataType(int reqId, int marketDataType) {
            marketData.onMarketDataType(reqId, marketDataType);
            requests.account().onMarketDataType(reqId, marketDataType);
        }

        @Override
        public void tickSnapshotEnd(int reqId) {
            marketData.onTickSnapshotEnd(reqId);
        }

        @Override
        public void historicalData(int reqId, Bar bar) {
            marketData.onHistoricalData(reqId, bar);
        }

        @Override
        public void historicalDataEnd(int reqId, String startDateStr, String endDateStr) {
            marketData.onHistoricalDataEnd(reqId);
        }

        @Override
        public void securityDefinitionOptionalParameter(int reqId, String exchange, int underlyingConId, String tradingClass,
                String multiplier, Set<String> expirations, Set<Double> strikes) {
            marketData.onOptionParameter(reqId, exchange, tradingClass, multiplier, expirations, strikes);
        }

        @Override
        public void securityDefinitionOptionalParameterEnd(int reqId) {
            marketData.onOptionParametersEnd(reqId);
        }

        @Override
        public void scannerParameters(String xml) {
            marketData.onScannerParameters(xml);
        }

        @Override
        public void scannerData(int reqId, int rank, ContractDetails contractDetails, String distance, String benchmark, String projection, String legsStr) {
            marketData.onScannerData(reqId, rank, contractDetails);
        }

        @Override
        public void scannerDataEnd(int reqId) {
            marketData.onScannerDataEnd(reqId);
        }

        @Override
        public void newsProviders(NewsProvider[] newsProviders) {
            requests.onNewsProviders(newsProviders);
        }

        @Override
        public void historicalNews(int requestId, String time, String providerCode, String articleId, String headline) {
            requests.onHistoricalNews(requestId, time, providerCode, articleId, headline);
        }

        @Override
        public void historicalNewsEnd(int requestId, boolean hasMore) {
            requests.onHistoricalNewsEnd(requestId, hasMore);
        }

        @Override
        public void connectionClosed() {
            requests.onDisconnected();
            marketData.onDisconnected();
            orders.onDisconnected();
            update(status.withState("disconnected", now(), "IB Gateway closed the connection."));
        }

        @Override
        public void error(Exception e) {
            if (!client.isConnected()) {
                requests.onDisconnected();
                marketData.onDisconnected();
                orders.onDisconnected();
                update(status.withState("disconnected", now(), "Connection to IB Gateway dropped: " + e.getMessage()));
            } else {
                log.warn("IB Gateway client error", e);
            }
        }

        @Override
        public void error(String str) {
            log.warn("IB Gateway: {}", str);
        }

        @Override
        public void error(int id, long errorTime, int errorCode, String errorMsg, String advancedOrderRejectJson) {
            switch (IbNotices.classify(errorCode)) {
                case CONNECTION_LOST -> update(status.withState("lost", now(), errorMsg));
                case CONNECTION_RESTORED -> update(status.withState("connected", now(), errorMsg));
                case NOT_CONNECTED -> { /* ensureConnected reports this with a clearer message */ }
                case FARM_STATUS -> log.debug("IB Gateway notice {}: {}", errorCode, errorMsg);
                case REQUEST_ERROR -> {
                    if (!orders.onError(id, errorCode, errorMsg) && !requests.account().onError(id, errorCode, errorMsg)
                            && !marketData.onError(id, errorCode, errorMsg)) {
                        log.warn("IB Gateway error {} on request {}: {}", errorCode, id, errorMsg);
                        requests.onRequestError(id, errorCode, errorMsg);
                    }
                }
            }
        }

        // --- The Account feed (AccountFeed) ---

        @Override
        public void updateAccountValue(String key, String value, String currency, String accountName) {
            requests.account().onAccountValue(key, value, currency, accountName);
        }

        @Override
        public void updatePortfolio(Contract contract, Decimal position, double marketPrice, double marketValue,
                double averageCost, double unrealizedPNL, double realizedPNL, String accountName) {
            requests.account().onPortfolio(contract, position, marketPrice, marketValue, averageCost, unrealizedPNL, accountName);
        }

        @Override
        public void updateAccountTime(String timeStamp) {
            requests.account().onAccountTime(timeStamp);
        }

        @Override
        public void accountDownloadEnd(String accountName) {
            requests.account().onAccountDownloadEnd(accountName);
        }

        @Override
        public void pnl(int reqId, double dailyPnL, double unrealizedPnL, double realizedPnL) {
            requests.account().onPnl(reqId, dailyPnL);
        }

        @Override
        public void pnlSingle(int reqId, Decimal pos, double dailyPnL, double unrealizedPnL, double realizedPnL, double value) {
            requests.account().onPnlSingle(reqId, dailyPnL, value);
        }

        @Override
        public void tickOptionComputation(int tickerId, int field, int tickAttrib, double impliedVol, double delta,
                double optPrice, double pvDividend, double gamma, double vega, double theta, double undPrice) {
            requests.account().onOptionComputation(tickerId, field, impliedVol, delta, gamma, vega, theta);
            marketData.onOptionComputation(tickerId, field, impliedVol, delta, gamma, vega, theta, undPrice);
        }

        @Override
        public void openOrder(int orderId, Contract contract, Order order, OrderState orderState) {
            orders.onOpenOrder(orderId, contract, order, orderState);
            if (!order.whatIf()) requests.account().onOpenOrder(contract, order, orderState.getStatus());
        }

        @Override
        public void openOrderEnd() {
            orders.onOpenOrderEnd();
            requests.account().onOpenOrderEnd();
        }

        // --- Orders (IbOrders) ---

        @Override
        public void orderStatus(int orderId, String status, Decimal filled, Decimal remaining, double avgFillPrice, long permId,
                int parentId, double lastFillPrice, int clientId, String whyHeld, double mktCapPrice) {
            orders.onOrderStatus(orderId, status, filled, remaining, avgFillPrice, permId, lastFillPrice, whyHeld);
        }

        @Override
        public void execDetails(int reqId, Contract contract, Execution execution) {
            orders.onExecution(contract, execution);
        }

        @Override
        public void commissionAndFeesReport(CommissionAndFeesReport report) {
            orders.onCommission(report.execId(), report.commissionAndFees(), report.currency(), report.realizedPNL());
        }
    }
}
