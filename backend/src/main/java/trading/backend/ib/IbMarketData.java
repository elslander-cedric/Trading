package trading.backend.ib;

import com.ib.client.Bar;
import com.ib.client.Contract;
import com.ib.client.ContractDescription;
import com.ib.client.ContractDetails;
import com.ib.client.EClientSocket;
import com.ib.client.ScannerSubscription;
import com.ib.client.TagValue;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Function;
import java.util.function.IntConsumer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import trading.backend.ib.MarketMapping.DailyBar;
import trading.backend.ib.MarketMapping.Instrument;
import trading.backend.ib.MarketMapping.Quote;
import trading.backend.ib.MarketMapping.QuoteBuilder;
import trading.backend.ib.MarketMapping.ScanResult;
import trading.backend.ib.MarketMapping.ScanRow;
import trading.backend.ib.MarketMapping.ScannerParameters;

/**
 * The allow-list's market data part, for Trade Ideas: symbol search, contract details,
 * price snapshots, daily bars, the market scanner and exchange rates. Read-only. Like {@link IbRequests},
 * it keeps IBKR's client private, so these methods are the only requests it can send.
 *
 * <p>IBKR's pacing limits are kept here: at most 40 messages a second in all; one symbol
 * search and one scan a second; history one request at a time and at most 60 in ten minutes.
 * Snapshots ask for "delayed-frozen" data (market data type 4), so a contract without a
 * real-time subscription still gets delayed prices, or the last close when the market is shut.
 */
public final class IbMarketData {

    private static final Logger log = LoggerFactory.getLogger(IbMarketData.class);

    /** Request ids start here, apart from those of other request types. */
    private static final int FIRST_REQUEST_ID = 200_000;
    /** IBKR ends a snapshot within 11 seconds. */
    private static final long SNAPSHOT_SECONDS = 12;
    private static final long LOOKUP_SECONDS = 10;
    private static final long HISTORY_SECONDS = 60;
    private static final long SCAN_SECONDS = 20;
    public static final int MAX_CONIDS = 50;
    public static final int MAX_SEARCH_RESULTS = 10;

    private final EClientSocket client;
    private final AtomicInteger nextId = new AtomicInteger(FIRST_REQUEST_ID);
    private final Map<Integer, Pending> pending = new ConcurrentHashMap<>();
    private final Map<Integer, ContractDetails> details = new ConcurrentHashMap<>();
    private final Pacing.Window messages = new Pacing.Window(40, 1_000);
    private final Pacing.Lane searches = new Pacing.Lane(new Pacing.Window(1, 1_000));
    private final Pacing.Lane history = new Pacing.Lane(new Pacing.Window(60, 600_000));
    private final Pacing.Lane scans = new Pacing.Lane(new Pacing.Window(1, 1_000));
    private volatile boolean delayedFrozenAsked;
    private CompletableFuture<ScannerParameters> scannerParameters;

    IbMarketData(EClientSocket client) {
        this.client = client;
    }

    /** Stocks and ETFs (and other listings) whose symbol or name matches, best match first, at most ten. */
    public CompletableFuture<List<Instrument>> search(String query) {
        CompletableFuture<ContractDescription[]> found =
                searches.submit(() -> call("symbol search", LOOKUP_SECONDS, null, id -> client.reqMatchingSymbols(id, query), null));
        return found.thenCompose(descriptions -> {
            var conIds = new LinkedHashSet<Integer>();
            for (var d : descriptions) {
                var c = d.contract();
                if (c != null && "STK".equals(c.getSecType()) && c.conid() > 0) conIds.add(c.conid());
            }
            return contracts(conIds.stream().limit(MAX_SEARCH_RESULTS).toList());
        });
    }

    /** The contracts with these ids, in the same order. Ids IBKR doesn't know are left out. */
    public CompletableFuture<List<Instrument>> contracts(List<Integer> conIds) {
        var lookups = conIds.stream().map(this::details).toList();
        return CompletableFuture.allOf(lookups.toArray(CompletableFuture[]::new))
                .thenApply(x -> lookups.stream().map(CompletableFuture::join).filter(Objects::nonNull).map(MarketMapping::instrumentOf).toList());
    }

    /** One snapshot per contract, in the same order. A contract IBKR has no data for gets null prices. */
    public CompletableFuture<List<Quote>> snapshots(List<Integer> conIds) {
        if (!delayedFrozenAsked) {
            delayedFrozenAsked = true;
            send(() -> client.reqMarketDataType(4));
        }
        var quotes = conIds.stream().map(conId -> details(conId).thenCompose(d -> {
            if (d == null) return CompletableFuture.completedFuture(new Quote(conId, null, null, null, null, null));
            return this.<Quote>call("snapshot", SNAPSHOT_SECONDS, p -> p.quote.build(conId),
                    id -> client.reqMktData(id, marketContract(d), "", true, false, null), client::cancelMktData);
        })).toList();
        return CompletableFuture.allOf(quotes.toArray(CompletableFuture[]::new))
                .thenApply(x -> quotes.stream().map(CompletableFuture::join).toList());
    }

    /**
     * How many units of `to` one unit of `from` is worth, from IBKR's IDEALPRO forex pair:
     * a quote snapshot where the account has forex data, else the last daily midpoint bar.
     * IDEALPRO lists each pair one way only (EUR.USD, not USD.EUR), so the other way is tried
     * when the first has no price. Null when neither has one.
     */
    public CompletableFuture<Double> exchangeRate(String from, String to) {
        return forex(from, to).thenCompose(rate -> rate != null
                ? CompletableFuture.completedFuture(rate)
                : forex(to, from).thenApply(inverse -> inverse == null || inverse == 0 ? null : 1 / inverse));
    }

    private CompletableFuture<Double> forex(String symbol, String currency) {
        if (!delayedFrozenAsked) {
            delayedFrozenAsked = true;
            send(() -> client.reqMarketDataType(4));
        }
        var c = new Contract();
        c.symbol(symbol);
        c.secType("CASH");
        c.currency(currency);
        c.exchange("IDEALPRO");
        CompletableFuture<Quote> quote = call("exchange rate", SNAPSHOT_SECONDS, p -> p.quote.build(0),
                id -> client.reqMktData(id, c, "", true, false, null), client::cancelMktData);
        return quote.thenApply(MarketMapping::midpoint).thenCompose(mid -> {
            if (mid != null) return CompletableFuture.completedFuture(mid);
            CompletableFuture<List<DailyBar>> bars = history.submit(() -> call("exchange rate history", HISTORY_SECONDS, null,
                    id -> client.reqHistoricalData(id, c, "", "5 D", "1 day", "MIDPOINT", 0, 1, false, null), client::cancelHistoricalData));
            return bars.handle((list, failure) -> failure != null || list == null || list.isEmpty() ? null : list.get(list.size() - 1).close());
        });
    }

    /** Two years of daily trade bars, oldest first, regular trading hours only. */
    public CompletableFuture<List<DailyBar>> dailyBars(int conId) {
        return details(conId).thenCompose(d -> {
            if (d == null) return CompletableFuture.failedFuture(new IllegalArgumentException("IBKR knows no contract " + conId + "."));
            return history.submit(() -> this.<List<DailyBar>>call("daily bars", HISTORY_SECONDS, null,
                    id -> client.reqHistoricalData(id, marketContract(d), "", "2 Y", "1 day", "TRADES", 1, 1, false, null),
                    client::cancelHistoricalData));
        });
    }

    /**
     * One run of a market scan. `priceAbove` and `avgVolumeAbove` are optional filters. The
     * subscription is cancelled as soon as the first results are in.
     */
    public CompletableFuture<ScanResult> scan(String instrument, String location, String scanCode, Double priceAbove, Double avgVolumeAbove, int rows) {
        var subscription = new ScannerSubscription();
        subscription.instrument(instrument);
        subscription.locationCode(location);
        subscription.scanCode(scanCode);
        subscription.numberOfRows(rows);
        var filters = new ArrayList<TagValue>();
        if (priceAbove != null) filters.add(new TagValue("priceAbove", String.valueOf(priceAbove)));
        if (avgVolumeAbove != null) filters.add(new TagValue("avgVolumeAbove", String.valueOf(avgVolumeAbove)));
        return scans.submit(() -> this.<ScanResult>call("scan", SCAN_SECONDS, null,
                id -> client.reqScannerSubscription(id, subscription, null, filters), client::cancelScannerSubscription));
    }

    /** The scanner's instruments, locations and scan codes. Asked once per connection. */
    public synchronized CompletableFuture<ScannerParameters> scannerParameters() {
        if (!client.isConnected()) return notConnected();
        if (scannerParameters == null || scannerParameters.isCompletedExceptionally()) {
            scannerParameters = new CompletableFuture<ScannerParameters>().orTimeout(SCAN_SECONDS, TimeUnit.SECONDS);
            send(client::reqScannerParameters);
        }
        return scannerParameters;
    }

    // --- Requests and their replies ---

    /** A request in flight. Which fields fill depends on the request type. */
    private static final class Pending {
        final String what;
        final CompletableFuture<Object> future = new CompletableFuture<>();
        final List<Object> items = Collections.synchronizedList(new ArrayList<>());
        final QuoteBuilder quote = new QuoteBuilder();
        /** What a snapshot's end, or a timeout, completes it with. Null for other requests. */
        final Function<Pending, ?> partial;
        /** Set when IBKR warned that scanner results are not precise. */
        volatile boolean imprecise;

        Pending(String what, Function<Pending, ?> partial) {
            this.what = what;
            this.partial = partial;
        }
    }

    /**
     * Sends one request under a new id and waits for its reply. On timeout, `partial` (when
     * given) completes it with what has arrived; otherwise it fails. `cancel` tells IBKR to stop.
     */
    @SuppressWarnings("unchecked")
    private <T> CompletableFuture<T> call(String what, long timeoutSeconds, Function<Pending, T> partial, IntConsumer request, IntConsumer cancel) {
        if (!client.isConnected()) return notConnected();
        int id = nextId.getAndIncrement();
        var p = new Pending(what, partial);
        pending.put(id, p);
        p.future.whenComplete((v, e) -> pending.remove(id));
        send(() -> {
            if (!p.future.isDone()) request.accept(id);
        });
        CompletableFuture.delayedExecutor(timeoutSeconds, TimeUnit.SECONDS).execute(() -> {
            boolean timedOut = partial != null ? p.future.complete(partial.apply(p)) : p.future.completeExceptionally(new TimeoutException());
            if (timedOut && cancel != null) send(() -> cancel.accept(id));
        });
        return (CompletableFuture<T>) p.future;
    }

    /** A contract's details, from the cache or IBKR. Null when IBKR doesn't know the id. */
    private CompletableFuture<ContractDetails> details(int conId) {
        var cached = details.get(conId);
        if (cached != null) return CompletableFuture.completedFuture(cached);
        var contract = new Contract();
        contract.conid(conId);
        CompletableFuture<List<ContractDetails>> all = call("contract details", LOOKUP_SECONDS, null, id -> client.reqContractDetails(id, contract), null);
        return all.thenApply(list -> {
            // A Stock can come once per exchange: prefer IBKR's SMART routing, else the first.
            var chosen = list.stream().filter(d -> "SMART".equals(d.contract().exchange())).findFirst().orElse(list.isEmpty() ? null : list.get(0));
            if (chosen != null) details.put(conId, chosen);
            return chosen;
        });
    }

    /** The contract to ask prices and bars for: the id and an exchange are enough. */
    private static Contract marketContract(ContractDetails d) {
        var c = new Contract();
        c.conid(d.contract().conid());
        String exchange = d.contract().exchange();
        c.exchange(exchange == null || exchange.isBlank() ? d.contract().primaryExch() : exchange);
        return c;
    }

    private void send(Runnable request) {
        Pacing.after(messages.reserve()).thenRun(() -> {
            if (client.isConnected()) request.run();
        });
    }

    private static <T> CompletableFuture<T> notConnected() {
        return CompletableFuture.failedFuture(new IllegalStateException("IB Gateway is not connected."));
    }

    private void complete(int id, Object value) {
        var p = pending.get(id);
        if (p != null) p.future.complete(value);
    }

    private void add(int id, Object item) {
        var p = pending.get(id);
        if (p != null) p.items.add(item);
    }

    // --- Callbacks from IbConnection's wrapper ---

    void onSymbolSamples(int id, ContractDescription[] descriptions) {
        complete(id, descriptions == null ? new ContractDescription[0] : descriptions);
    }

    void onContractDetails(int id, ContractDetails d) {
        add(id, d);
    }

    void onContractDetailsEnd(int id) {
        var p = pending.get(id);
        if (p != null) p.future.complete(List.copyOf(p.items));
    }

    void onTickPrice(int id, int field, double price) {
        var p = pending.get(id);
        if (p != null) p.quote.tick(field, price);
    }

    void onMarketDataType(int id, int type) {
        var p = pending.get(id);
        if (p != null) p.quote.dataType(type);
    }

    void onTickSnapshotEnd(int id) {
        var p = pending.get(id);
        if (p != null && p.partial != null) p.future.complete(p.partial.apply(p));
    }

    void onHistoricalData(int id, Bar bar) {
        add(id, new DailyBar(MarketMapping.barDate(bar.time()), bar.open(), bar.high(), bar.low(), bar.close(),
                bar.volume() == null ? 0 : bar.volume().longValue()));
    }

    void onHistoricalDataEnd(int id) {
        onContractDetailsEnd(id);
    }

    void onScannerData(int id, int rank, ContractDetails d) {
        var c = d.contract();
        add(id, new ScanRow(rank, c.conid(), c.symbol(), c.getSecType(), c.primaryExch() == null || c.primaryExch().isBlank() ? c.exchange() : c.primaryExch(), c.currency()));
    }

    void onScannerDataEnd(int id) {
        var p = pending.get(id);
        if (p == null) return;
        @SuppressWarnings("unchecked")
        var rows = (List<ScanRow>) (List<?>) List.copyOf(p.items);
        p.future.complete(new ScanResult(rows, !p.imprecise));
        send(() -> client.cancelScannerSubscription(id));
    }

    synchronized void onScannerParameters(String xml) {
        if (scannerParameters == null || scannerParameters.isDone()) return;
        try {
            scannerParameters.complete(MarketMapping.parseScannerParameters(xml));
        } catch (RuntimeException e) {
            scannerParameters.completeExceptionally(e);
        }
    }

    /** Takes an error meant for one of these requests. Returns false when it is someone else's. */
    boolean onError(int id, int code, String message) {
        var p = pending.get(id);
        if (p == null) return id >= FIRST_REQUEST_ID;
        if (MarketMapping.isNotice(code)) {
            if (code == 492) p.imprecise = true;
            log.debug("IB Gateway notice {} on {} {}: {}", code, p.what, id, message);
            return true;
        }
        log.info("IB Gateway error {} on {} {}: {}", code, p.what, id, message);
        if (code == 200 && "contract details".equals(p.what)) {
            p.future.complete(List.of());
        } else if (p.partial != null) {
            // No data for this one contract: the others still count.
            p.future.complete(p.partial.apply(p));
        } else {
            p.future.completeExceptionally(new IllegalStateException("IBKR error " + code + ": " + message));
        }
        return true;
    }

    synchronized void onDisconnected() {
        delayedFrozenAsked = false;
        var failure = new IllegalStateException("IB Gateway disconnected.");
        for (var p : List.copyOf(pending.values())) p.future.completeExceptionally(failure);
        if (scannerParameters != null) scannerParameters.completeExceptionally(failure);
    }
}
