package trading.backend.ib;

import com.ib.client.EClientSocket;
import java.time.Instant;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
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
    private CompletableFuture<List<News.Provider>> pendingProviders;
    /** News request ids get their own range, so they never meet another request's ids. */
    private int nextNewsId = 7_000_000;
    private final Map<Integer, News.Collector> newsCollectors = new HashMap<>();
    private final Map<Integer, CompletableFuture<News.Headlines>> pendingNews = new HashMap<>();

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

    /** The news providers this account can read (reqNewsProviders). */
    public synchronized CompletableFuture<List<News.Provider>> newsProviders() {
        if (!client.isConnected()) return CompletableFuture.failedFuture(new IllegalStateException("IB Gateway is not connected."));
        if (pendingProviders == null || pendingProviders.isDone()) {
            pendingProviders = new CompletableFuture<List<News.Provider>>().orTimeout(TIMEOUT_SECONDS, TimeUnit.SECONDS);
            client.reqNewsProviders();
        }
        return pendingProviders;
    }

    /** Headlines for one contract (reqHistoricalNews). Never article bodies. */
    public synchronized CompletableFuture<News.Headlines> newsHeadlines(News.Query q) {
        if (!client.isConnected()) return CompletableFuture.failedFuture(new IllegalStateException("IB Gateway is not connected."));
        int id = nextNewsId++;
        var future = new CompletableFuture<News.Headlines>().orTimeout(TIMEOUT_SECONDS, TimeUnit.SECONDS);
        future.whenComplete((r, e) -> forgetNews(id));
        newsCollectors.put(id, new News.Collector());
        pendingNews.put(id, future);
        // IBKR reads startDateTime as the newest moment and endDateTime as the oldest (see News.oldestOf).
        client.reqHistoricalNews(id, q.conid(), News.providerCodes(q), "", News.oldestOf(q, Instant.now()), q.max(), null);
        return future;
    }

    private synchronized void forgetNews(int id) {
        newsCollectors.remove(id);
        pendingNews.remove(id);
    }

    // --- Callbacks from IbConnection's wrapper ---

    synchronized void onNewsProviders(com.ib.client.NewsProvider[] providers) {
        if (pendingProviders == null) return;
        pendingProviders.complete(Arrays.stream(providers).map(p -> new News.Provider(p.providerCode(), p.providerName())).toList());
    }

    synchronized void onHistoricalNews(int id, String time, String provider, String articleId, String headline) {
        var c = newsCollectors.get(id);
        if (c != null) c.add(News.headline(time, provider, articleId, headline));
    }

    synchronized void onHistoricalNewsEnd(int id, boolean hasMore) {
        var c = newsCollectors.get(id);
        var f = pendingNews.get(id);
        if (c != null && f != null) f.complete(c.end(hasMore));
    }

    /** An IBKR error about one request: fails it, if it is a pending news request. */
    synchronized void onRequestError(int id, int code, String message) {
        var f = pendingNews.get(id);
        if (f != null) f.completeExceptionally(new IllegalStateException("IBKR error " + code + ": " + message));
    }

    synchronized void onCurrentTime(long time) {
        if (pendingTime != null) pendingTime.complete(time);
    }

    synchronized void onDisconnected() {
        account.onDisconnected();
        var gone = new IllegalStateException("IB Gateway disconnected.");
        if (pendingTime != null) pendingTime.completeExceptionally(gone);
        if (pendingProviders != null) pendingProviders.completeExceptionally(gone);
        for (var f : List.copyOf(pendingNews.values())) f.completeExceptionally(gone);
    }
}
