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
import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.BiFunction;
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
import trading.backend.ib.OptionMapping.OptionContract;
import trading.backend.ib.OptionMapping.OptionParameters;
import trading.backend.ib.OptionMapping.OptionQuote;
import trading.backend.ib.OptionMapping.ParameterRow;

/**
 * The allow-list's market data part, for Trade Ideas, the Option Chain and the order guards:
 * symbol search, contract details, price snapshots, daily bars, the market scanner, an
 * Underlying's option parameters, an expiry's Options and their snapshots with Greeks, and
 * exchange rates. Read-only: no order calls. Like {@link IbRequests},
 * it keeps IBKR's client private, so these methods are the only requests it can send.
 *
 * <p>IBKR's pacing limits are kept here: at most 40 messages a second in all; one symbol
 * search and one scan a second; history one request at a time and at most 60 in ten minutes;
 * at most {@value #MAX_OPEN_SNAPSHOTS} snapshots open at once, so a chain of many strikes stays
 * well inside the account's market data lines (100 by default, some held by the Account feed).
 * Snapshots ask for "delayed-frozen" data (market data type 4), so a contract without a
 * real-time subscription still gets delayed prices, or the last close when the market is shut.
 */
public final class IbMarketData {

    private static final Logger log = LoggerFactory.getLogger(IbMarketData.class);

    /** Request ids start here, apart from those of other request types. */
    private static final int FIRST_REQUEST_ID = 200_000;
    /** IBKR ends a snapshot within 11 seconds. */
    private static final long SNAPSHOT_SECONDS = 12;
    /**
     * Option snapshots often run the full 11 seconds. Once bid and ask are in, one is ended this
     * much later, for stragglers such as the last price and the model Greeks...
     */
    private static final long OPTION_SETTLE_MILLIS = 1_000;
    /** ...or, while the model Greeks are still missing, this much later again. Some never come. */
    private static final long OPTION_GREEKS_MILLIS = 2_000;
    private static final long LOOKUP_SECONDS = 10;
    private static final String OPTION_SNAPSHOT = "option snapshot";
    private static final long HISTORY_SECONDS = 60;
    private static final long SCAN_SECONDS = 20;
    public static final int MAX_CONIDS = 50;
    public static final int MAX_SEARCH_RESULTS = 10;
    /** The most strikes one optionContracts call asks for (a call and a put each). */
    public static final int MAX_STRIKES = 25;
    static final int MAX_OPEN_SNAPSHOTS = 40;

    private final EClientSocket client;
    private final AtomicInteger nextId = new AtomicInteger(FIRST_REQUEST_ID);
    private final Map<Integer, Pending> pending = new ConcurrentHashMap<>();
    private final Map<Integer, ContractDetails> details = new ConcurrentHashMap<>();
    private final Pacing.Window messages = new Pacing.Window(40, 1_000);
    private final Pacing.Lane searches = new Pacing.Lane(new Pacing.Window(1, 1_000));
    private final Pacing.Lane history = new Pacing.Lane(new Pacing.Window(60, 600_000));
    private final Pacing.Lane scans = new Pacing.Lane(new Pacing.Window(1, 1_000));
    private final Pacing.Gate snapshotLines = new Pacing.Gate(MAX_OPEN_SNAPSHOTS);
    /** Option parameters change at most daily: asked once per Underlying and connection. */
    private final Map<Integer, CompletableFuture<OptionParameters>> optionParameters = new ConcurrentHashMap<>();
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
        return snapshots(conIds, "snapshot", conId -> new Quote(conId, null, null, null, null, null), Pending::quote);
    }

    /**
     * One snapshot per Option, in the same order, with IBKR's implied volatility and Greeks
     * (tickOptionComputation, sent with every Option snapshot). An Option IBKR has no data for
     * gets nulls.
     */
    public CompletableFuture<List<OptionQuote>> optionSnapshots(List<Integer> conIds) {
        return snapshots(conIds, OPTION_SNAPSHOT,
                conId -> new OptionQuote(conId, null, null, null, null, null, null, null, null, null, null, null), Pending::optionQuote);
    }

    /** Non-regulatory snapshots (free), at most {@value #MAX_OPEN_SNAPSHOTS} open at once. */
    private <T> CompletableFuture<List<T>> snapshots(List<Integer> conIds, String what, Function<Integer, T> none, BiFunction<Pending, Integer, T> build) {
        if (!delayedFrozenAsked) {
            delayedFrozenAsked = true;
            send(() -> client.reqMarketDataType(4));
        }
        var quotes = conIds.stream().map(conId -> details(conId).thenCompose(d -> {
            if (d == null) return CompletableFuture.completedFuture(none.apply(conId));
            return snapshotLines.submit(() -> this.<T>call(what, SNAPSHOT_SECONDS, p -> build.apply(p, conId),
                    id -> client.reqMktData(id, marketContract(d), "", true, false, null), client::cancelMktData));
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

    /**
     * What IBKR lists for an Underlying's Options (reqSecDefOptParams): exchanges, trading
     * classes, multipliers, expiries and strikes. The strikes are every strike of any expiry;
     * {@link #optionContracts} gives those one expiry really has.
     */
    public CompletableFuture<OptionParameters> optionParameters(int underConId) {
        var cached = optionParameters.get(underConId);
        if (cached != null && !cached.isCompletedExceptionally()) return cached;
        var future = details(underConId).thenCompose(d -> {
            if (d == null) return CompletableFuture.failedFuture(new IllegalArgumentException("IBKR knows no contract " + underConId + "."));
            var u = d.contract();
            CompletableFuture<List<ParameterRow>> rows = call("option parameters", LOOKUP_SECONDS, null,
                    id -> client.reqSecDefOptParams(id, u.symbol(), "", u.getSecType(), u.conid()), null);
            return rows.thenApply(list -> OptionMapping.parameters(u.conid(), u.symbol(), u.currency(), list));
        });
        optionParameters.put(underConId, future);
        return future;
    }

    /**
     * The Options of one expiry and trading class at these strikes, SMART-routed, lowest strike
     * first and the call before the put. One contract details request per strike: asking for the
     * whole expiry at once takes IBKR over ten seconds for SPY. A strike the expiry doesn't have
     * (IBKR error 200) is left out.
     */
    public CompletableFuture<List<OptionContract>> optionContracts(int underConId, String tradingClass, String expiry, List<Double> strikes) {
        return details(underConId).thenCompose(d -> {
            if (d == null) return CompletableFuture.failedFuture(new IllegalArgumentException("IBKR knows no contract " + underConId + "."));
            var lookups = strikes.stream().map(strike -> {
                var query = new Contract();
                query.symbol(d.contract().symbol());
                query.secType("OPT");
                query.exchange("SMART");
                query.currency(d.contract().currency());
                query.tradingClass(tradingClass);
                query.lastTradeDateOrContractMonth(expiry.replace("-", ""));
                query.strike(strike);
                return this.<List<ContractDetails>>call("option contracts", LOOKUP_SECONDS, null, id -> client.reqContractDetails(id, query), null);
            }).toList();
            return CompletableFuture.allOf(lookups.toArray(CompletableFuture[]::new)).thenApply(x -> {
                var found = lookups.stream().flatMap(f -> f.join().stream()).toList();
                // Cached, so their snapshots need no second lookup.
                for (var o : found) details.put(o.contract().conid(), o);
                return found.stream()
                        .map(OptionMapping::contractOf)
                        .sorted(Comparator.comparingDouble(OptionContract::strike).thenComparing(OptionContract::right))
                        .toList();
            });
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
        final OptionMapping.OptionQuoteBuilder option = new OptionMapping.OptionQuoteBuilder();
        /** What a snapshot's end, or a timeout, completes it with. Null for other requests. */
        final Function<Pending, ?> partial;
        /** Set when IBKR warned that scanner results are not precise. */
        volatile boolean imprecise;
        /** Set once an option snapshot's early end is scheduled. */
        volatile boolean settling;

        Pending(String what, Function<Pending, ?> partial) {
            this.what = what;
            this.partial = partial;
        }

        Quote quote(int conId) {
            return quote.build(conId);
        }

        OptionQuote optionQuote(int conId) {
            return option.build(conId);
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
        if (p == null) return;
        p.quote.tick(field, price);
        p.option.tick(field, price);
        settleOption(id, p);
    }

    void onMarketDataType(int id, int type) {
        var p = pending.get(id);
        if (p == null) return;
        p.quote.dataType(type);
        p.option.dataType(type);
    }

    void onOptionComputation(int id, int field, double impliedVol, double delta, double gamma, double vega, double theta, double undPrice) {
        var p = pending.get(id);
        if (p == null) return;
        p.option.computation(field, impliedVol, delta, gamma, vega, theta, undPrice);
        settleOption(id, p);
    }

    /** Ends an option snapshot soon after it has what the chain needs, rather than after IBKR's 11 seconds. */
    private void settleOption(int id, Pending p) {
        if (!OPTION_SNAPSHOT.equals(p.what) || p.settling || !p.option.hasQuote()) return;
        p.settling = true;
        Runnable end = () -> {
            if (p.future.complete(p.partial.apply(p))) send(() -> client.cancelMktData(id));
        };
        CompletableFuture.delayedExecutor(OPTION_SETTLE_MILLIS, TimeUnit.MILLISECONDS).execute(() -> {
            if (p.option.hasModel()) end.run();
            else CompletableFuture.delayedExecutor(OPTION_GREEKS_MILLIS, TimeUnit.MILLISECONDS).execute(end);
        });
    }

    void onOptionParameter(int id, String exchange, String tradingClass, String multiplier, Set<String> expirations, Set<Double> strikes) {
        add(id, new ParameterRow(exchange, tradingClass, multiplier, List.copyOf(expirations), List.copyOf(strikes)));
    }

    void onOptionParametersEnd(int id) {
        onContractDetailsEnd(id);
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
        if (code == 200 && ("contract details".equals(p.what) || "option contracts".equals(p.what))) {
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
        optionParameters.clear();
        var failure = new IllegalStateException("IB Gateway disconnected.");
        for (var p : List.copyOf(pending.values())) p.future.completeExceptionally(failure);
        if (scannerParameters != null) scannerParameters.completeExceptionally(failure);
    }
}
