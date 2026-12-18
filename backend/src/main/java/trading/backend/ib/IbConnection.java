package trading.backend.ib;

import com.ib.client.DefaultEWrapper;
import com.ib.client.EClientSocket;
import com.ib.client.EJavaSignal;
import com.ib.client.EReader;
import com.ib.client.NewsProvider;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import trading.backend.Config;

/**
 * The one connection to IB Gateway, through IBKR's official Java client. It connects at
 * start, and again every few seconds while IB Gateway is down or logged out, and reports
 * every status change. Requests go through {@link #requests()}, the allow-list.
 */
public final class IbConnection {

    private static final Logger log = LoggerFactory.getLogger(IbConnection.class);
    private static final long RETRY_SECONDS = 5;

    private final Config config;
    private final Consumer<ConnectionStatus> onChange;
    private final EJavaSignal signal = new EJavaSignal();
    private final EClientSocket client;
    private final IbRequests requests;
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
        this.status = ConnectionStatus.initial(config.ibHost(), config.ibPort(), now());
    }

    public ConnectionStatus status() {
        return status;
    }

    public IbRequests requests() {
        return requests;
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
            // IBKR sends this once the API session is ready.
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
            update(status.withState("disconnected", now(), "IB Gateway closed the connection."));
        }

        @Override
        public void error(Exception e) {
            if (!client.isConnected()) {
                requests.onDisconnected();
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
                    log.warn("IB Gateway error {} on request {}: {}", errorCode, id, errorMsg);
                    requests.onRequestError(id, errorCode, errorMsg);
                }
            }
        }
    }
}
