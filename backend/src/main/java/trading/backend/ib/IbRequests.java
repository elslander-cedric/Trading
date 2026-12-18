package trading.backend.ib;

import com.ib.client.EClientSocket;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

/**
 * The allow-list: the only IBKR requests the app can make. Nothing else gets the
 * EClientSocket, so a request that is not a method here cannot be sent. Until stage 2
 * there are no order methods at all (ADR 0005); IB Gateway's Read-Only API setting is the
 * second guard.
 */
public final class IbRequests {

    private static final long TIMEOUT_SECONDS = 10;

    private final EClientSocket client;
    private final AccountFeed account;
    private CompletableFuture<Long> pendingTime;

    IbRequests(EClientSocket client) {
        this.client = client;
        this.account = new AccountFeed(client);
    }

    /** The Account's totals, cash, Positions and open orders (read-only subscriptions). */
    public AccountFeed account() {
        return account;
    }

    /** IB Gateway's clock, in epoch seconds. Doubles as a round-trip check. */
    public synchronized CompletableFuture<Long> currentTime() {
        if (!client.isConnected()) return CompletableFuture.failedFuture(new IllegalStateException("IB Gateway is not connected."));
        if (pendingTime == null || pendingTime.isDone()) {
            pendingTime = new CompletableFuture<Long>().orTimeout(TIMEOUT_SECONDS, TimeUnit.SECONDS);
            client.reqCurrentTime();
        }
        return pendingTime;
    }

    // --- Callbacks from IbConnection's wrapper ---

    synchronized void onCurrentTime(long time) {
        if (pendingTime != null) pendingTime.complete(time);
    }

    synchronized void onDisconnected() {
        account.onDisconnected();
        if (pendingTime != null) pendingTime.completeExceptionally(new IllegalStateException("IB Gateway disconnected."));
    }
}
