package trading.backend.orders;

import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.BiConsumer;
import java.util.stream.Stream;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import trading.backend.ib.ConnectionStatus;
import trading.backend.ib.PortfolioSnapshot;

/**
 * Manual orders, behind the hard guards of ADR 0002 (ADR 0007). Every order takes two steps:
 *
 * <ol>
 *   <li>{@link #review}: the guards check the order against the Account and the Order Value
 *       Limit, then IBKR's What-if Check gives its margin and commission. The reply carries a
 *       review id. Allowed in Read-only Mode, since nothing is transmitted.</li>
 *   <li>{@link #submit}: transmits exactly the reviewed order, once, in Trading Mode, and only
 *       within {@value #REVIEW_VALID_SECONDS} seconds of a passed What-if Check. The guards run
 *       again on fresh Account data first.</li>
 * </ol>
 *
 * Every review, submission, status change, Execution, commission, error and cancel goes to the
 * Order Journal, and status changes and Executions are pushed as events.
 */
public final class OrderEngine implements OrderEvents {

    private static final Logger log = LoggerFactory.getLogger(OrderEngine.class);
    public static final long REVIEW_VALID_SECONDS = 60;
    private static final DateTimeFormatter ID_TIME = DateTimeFormatter.ofPattern("yyyyMMdd-HHmmss").withZone(ZoneOffset.UTC);

    /**
     * The answer to a review.
     *
     * @param reviewId   pass it to submit; also the Order Journal id
     * @param passed     true when every guard and the What-if Check passed
     * @param validUntil ISO time after which submit refuses this review; null when not passed
     */
    public record Review(
            String reviewId,
            boolean passed,
            List<String> refusals,
            String account,
            String description,
            OrderGuards.Assessment assessment,
            WhatIf whatIf,
            String reviewedAt,
            String validUntil) {}

    /** A passed review, waiting for submit. */
    private record Passed(String id, OrderTicket ticket, String account, Instant at) {}

    private final OrderBroker broker;
    private final OrderSettings settings;
    private final OrderJournal journal;
    private final Clock clock;
    private final BiConsumer<String, Object> push;
    private final TradingMode mode;
    private final SecureRandom random = new SecureRandom();
    private final Map<String, Passed> passed = new ConcurrentHashMap<>();
    /** IBKR order id → Order Journal id, for orders this backend placed. */
    private final Map<Integer, String> journalIds = new ConcurrentHashMap<>();
    private final Map<String, String> executionJournal = new ConcurrentHashMap<>();
    private final Map<Integer, String> lastStatus = new ConcurrentHashMap<>();

    public OrderEngine(OrderBroker broker, OrderSettings settings, OrderJournal journal, Clock clock, BiConsumer<String, Object> push) {
        this.broker = broker;
        this.settings = settings;
        this.journal = journal;
        this.clock = clock;
        this.push = push;
        this.mode = new TradingMode(clock, state -> push.accept("tradingMode", modeInfo()));
        for (var e : journal.list(Integer.MAX_VALUE)) {
            if (e.ibOrderId() != null && e.clientId() != null && e.clientId() == broker.clientId()) journalIds.put(e.ibOrderId(), e.id());
        }
        broker.listen(this);
    }

    // --- Trading Mode ---

    public void onConnection(ConnectionStatus status) {
        mode.onConnection(status);
    }

    public boolean isTrading() {
        return mode.isTrading();
    }

    /** The mode, the Account it applies to and the guards' settings, for the order ticket. */
    public Map<String, Object> modeInfo() {
        var state = mode.state();
        String account = broker.accountId();
        var info = new LinkedHashMap<String, Object>();
        info.put("mode", state.mode());
        info.put("since", state.since());
        info.put("reason", state.reason());
        info.put("account", account);
        info.put("paperAccount", OrderGuards.isPaperAccount(account));
        info.put("liveAccountAllowed", settings.allowLiveAccount());
        info.put("accountLocked", OrderGuards.accountRefusal(account, settings));
        info.put("orderValueLimit", settings.orderValueLimit());
        info.put("limitCurrency", settings.limitCurrency());
        info.put("currencyLimits", settings.currencyLimits());
        info.put("settingsProblem", settings.problem());
        info.put("reviewValidSeconds", REVIEW_VALID_SECONDS);
        return info;
    }

    /** Switches mode. Trading Mode needs a connected Account that orders may go to, and an Order Value Limit. */
    public Map<String, Object> setMode(String wanted) {
        if (TradingMode.READ_ONLY.equals(wanted)) {
            mode.readOnly("Switched to Read-only Mode.");
            return modeInfo();
        }
        if (!TradingMode.TRADING.equals(wanted)) throw new IllegalArgumentException("mode must be \"trading\" or \"read-only\".");
        String account = broker.accountId();
        if (account == null) throw new IllegalStateException("IB Gateway is not connected, so Trading Mode can't start.");
        String locked = OrderGuards.accountRefusal(account, settings);
        if (locked != null) throw new IllegalStateException(locked);
        if (settings.orderValueLimit() == null) throw new IllegalStateException(settings.problem());
        mode.trade(account, "Switched to Trading Mode for " + account + ".");
        return modeInfo();
    }

    // --- Review ---

    public CompletableFuture<Review> review(OrderTicket ticket) {
        String account = broker.accountId();
        String now = clock.instant().toString();
        String id = newId();
        String locked = OrderGuards.accountRefusal(account, settings);
        if (locked != null) {
            var entry = refused(id, now, account, ticket, List.of(), null, List.of(locked));
            return CompletableFuture.completedFuture(answer(entry, null));
        }
        var contracts = broker.contracts(ticket.conIds());
        var snapshot = broker.account(account);
        var working = broker.openOrders();
        return contracts.thenCompose(cs -> snapshot.thenCompose(acct -> withRates(acct, cs))
                .thenCombine(working, (acct, open) -> OrderGuards.assess(ticket, cs, acct, open, settings))
                .thenCompose(assessment -> {
                    if (!assessment.passed()) {
                        var entry = refused(id, now, account, ticket, cs, assessment, assessment.refusals());
                        return CompletableFuture.completedFuture(answer(entry, null));
                    }
                    return broker.whatIf(ticket, cs, account).handle((whatIf, failure) -> {
                        String at = clock.instant().toString();
                        if (failure != null) {
                            String why = "The What-if Check failed: " + messageOf(failure);
                            var entry = new OrderJournal.Entry(OrderJournal.SCHEMA_VERSION, id, now, at, account, ticket.tradeIdeaId(), "what-if failed",
                                    ticket, cs, assessment, null, null, null, null, List.of(event(at, "what-if failed", Map.of("error", why))));
                            journal.save(entry);
                            return answer(entry, List.of(why));
                        }
                        var entry = new OrderJournal.Entry(OrderJournal.SCHEMA_VERSION, id, now, at, account, ticket.tradeIdeaId(), "reviewed",
                                ticket, cs, assessment, whatIf, null, null, null, List.of(event(at, "review", Map.of())));
                        journal.save(entry);
                        passed.put(id, new Passed(id, ticket, account, clock.instant()));
                        return answer(entry, null);
                    });
                }));
    }

    private OrderJournal.Entry refused(String id, String now, String account, OrderTicket ticket, List<ContractInfo> cs,
            OrderGuards.Assessment assessment, List<String> refusals) {
        var entry = new OrderJournal.Entry(OrderJournal.SCHEMA_VERSION, id, now, now, account, ticket.tradeIdeaId(), "refused",
                ticket, cs, assessment, null, null, null, null, List.of(event(now, "refused", Map.of("refusals", refusals))));
        journal.save(entry);
        return entry;
    }

    private Review answer(OrderJournal.Entry e, List<String> extra) {
        boolean ok = "reviewed".equals(e.state());
        List<String> refusals = extra != null ? extra
                : e.assessment() != null && !e.assessment().passed() ? e.assessment().refusals()
                : ok ? List.of() : refusalsOf(e);
        Instant at = Instant.parse(e.updatedAt());
        return new Review(e.id(), ok, refusals, e.account(), e.assessment() == null ? null : e.assessment().description(), e.assessment(),
                e.whatIf(), e.updatedAt(), ok ? at.plusSeconds(REVIEW_VALID_SECONDS).toString() : null);
    }

    @SuppressWarnings("unchecked")
    private static List<String> refusalsOf(OrderJournal.Entry e) {
        var last = e.events().get(e.events().size() - 1);
        var r = last.data().get("refusals");
        return r instanceof List<?> l ? (List<String>) l : List.of();
    }

    // --- Submit and cancel ---

    public CompletableFuture<Map<String, Object>> submit(String reviewId) {
        if (!mode.isTrading()) return failed("Read-only Mode: switch to Trading Mode before sending an order.");
        var p = passed.remove(reviewId);
        if (p == null) return failed("No passed Order Review " + reviewId + " is waiting: each review can be submitted once. Review the order again.");
        if (tooOld(p)) return failed("The What-if Check for " + reviewId + " is more than " + REVIEW_VALID_SECONDS + " seconds old. Review the order again.");
        String account = broker.accountId();
        if (account == null || !account.equals(p.account()) || !account.equals(mode.state().account())) {
            return failed("The Account changed since the review. Review the order again.");
        }
        String locked = OrderGuards.accountRefusal(account, settings);
        if (locked != null) return failed(locked);
        // The Account may have changed in the meantime (a fill, another order): check again.
        var contracts = broker.contracts(p.ticket().conIds());
        var snapshot = broker.account(account);
        var working = broker.openOrders();
        return contracts.thenCompose(cs -> snapshot.thenCompose(acct -> withRates(acct, cs)).thenCombine(working, (acct, open) -> {
            var again = OrderGuards.assess(p.ticket(), cs, acct, open, settings);
            String now = clock.instant().toString();
            if (!again.passed()) {
                journal.update(p.id(), e -> e.with(now, null, event(now, "submit refused", Map.of("refusals", again.refusals()))));
                throw new IllegalStateException(String.join(" ", again.refusals()));
            }
            if (!mode.isTrading()) throw new IllegalStateException("Read-only Mode: switch to Trading Mode before sending an order.");
            if (tooOld(p)) throw new IllegalStateException("The What-if Check for " + reviewId + " is more than " + REVIEW_VALID_SECONDS + " seconds old. Review the order again.");
            int orderId = broker.place(p.ticket(), cs, account, p.id());
            journalIds.put(orderId, p.id());
            journal.update(p.id(), e -> e.submitted(now, orderId, broker.clientId(), event(now, "submitted", Map.of("orderId", orderId))));
            log.info("Order {} submitted as IBKR order {}", p.id(), orderId);
            var reply = new LinkedHashMap<String, Object>();
            reply.put("journalId", p.id());
            reply.put("orderId", orderId);
            reply.put("state", "submitted");
            return (Map<String, Object>) reply;
        }));
    }

    /**
     * The Account with an exchange rate for each currency the guards need. IBKR reports rates
     * only for currencies the Account holds, so the others come from a forex quote.
     */
    private CompletableFuture<PortfolioSnapshot> withRates(PortfolioSnapshot acct, List<ContractInfo> cs) {
        String base = acct.baseCurrency();
        var known = acct.exchangeRates() == null ? Map.<String, Double>of() : acct.exchangeRates();
        var unlimited = cs.stream().map(ContractInfo::currency).filter(c -> c != null && !settings.currencyLimits().containsKey(c)).toList();
        if (unlimited.isEmpty()) return CompletableFuture.completedFuture(acct);
        var missing = Stream.concat(unlimited.stream(), Stream.of(settings.limitCurrency()))
                .filter(c -> c != null && base != null && !c.equals(base) && !known.containsKey(c))
                .distinct()
                .toList();
        if (missing.isEmpty()) return CompletableFuture.completedFuture(acct);
        var lookups = missing.stream().map(c -> broker.exchangeRate(c, base).exceptionally(e -> null)).toList();
        return CompletableFuture.allOf(lookups.toArray(CompletableFuture[]::new)).thenApply(x -> {
            var rates = new TreeMap<>(known);
            for (int i = 0; i < missing.size(); i++) {
                Double r = lookups.get(i).join();
                if (r != null) rates.put(missing.get(i), r);
            }
            return new PortfolioSnapshot(acct.accountId(), base, acct.updatedAt(), acct.totals(), rates, acct.cash(), acct.positions(), acct.openOrders());
        });
    }

    private boolean tooOld(Passed p) {
        return Duration.between(p.at(), clock.instant()).toMillis() > REVIEW_VALID_SECONDS * 1000;
    }

    /** Asks IBKR to cancel an order this backend placed, by its Order Journal id. */
    public CompletableFuture<Map<String, Object>> cancel(String journalId) {
        if (!mode.isTrading()) return failed("Read-only Mode: switch to Trading Mode before cancelling an order.");
        var entry = journal.get(journalId);
        if (entry == null || entry.ibOrderId() == null) return failed("No submitted order " + journalId + " in the Order Journal.");
        if (entry.clientId() == null || entry.clientId() != broker.clientId()) {
            return failed("Order " + journalId + " was placed by API client " + entry.clientId() + ", so this backend can't cancel it.");
        }
        broker.cancel(entry.ibOrderId());
        String now = clock.instant().toString();
        journal.update(journalId, e -> e.with(now, null, event(now, "cancel requested", Map.of("orderId", entry.ibOrderId()))));
        var reply = new LinkedHashMap<String, Object>();
        reply.put("journalId", journalId);
        reply.put("orderId", entry.ibOrderId());
        reply.put("state", "cancel requested");
        return CompletableFuture.completedFuture(reply);
    }

    public CompletableFuture<List<WorkingOrder>> openOrders() {
        return broker.openOrders();
    }

    public List<OrderJournal.Entry> journal(int max) {
        return journal.list(max);
    }

    // --- IBKR's order events ---

    @Override
    public void onOpenOrder(int orderId, String orderRef, long permId, int clientId) {
        if (clientId != broker.clientId() || !OrderJournal.isId(orderRef)) return;
        var e = journal.get(orderRef);
        if (e == null) return;
        journalIds.putIfAbsent(orderId, orderRef);
        if (e.permId() == null && permId != 0) journal.update(orderRef, x -> x.withPermId(permId));
    }

    @Override
    public void onStatus(Status s) {
        String id = journalIds.get(s.orderId());
        if (id == null) return;
        // IBKR repeats a status; only changes are recorded.
        String key = s.status() + "|" + s.filled();
        if (key.equals(lastStatus.put(s.orderId(), key))) return;
        String now = clock.instant().toString();
        var data = new LinkedHashMap<String, Object>();
        data.put("status", s.status());
        data.put("filled", s.filled());
        data.put("remaining", s.remaining());
        data.put("avgFillPrice", s.avgFillPrice());
        if (s.whyHeld() != null && !s.whyHeld().isBlank()) data.put("whyHeld", s.whyHeld());
        journal.update(id, e -> {
            var next = e.with(now, s.status(), event(now, "status", data));
            return next.permId() == null && s.permId() != 0 ? next.withPermId(s.permId()) : next;
        });
        var pushed = new LinkedHashMap<String, Object>(data);
        pushed.put("journalId", id);
        pushed.put("orderId", s.orderId());
        pushed.put("permId", s.permId());
        push.accept("orderStatus", pushed);
    }

    @Override
    public void onExecution(Execution x) {
        String id = OrderJournal.isId(x.orderRef()) && journal.get(x.orderRef()) != null ? x.orderRef() : journalIds.get(x.orderId());
        if (id == null || executionJournal.putIfAbsent(x.execId(), id) != null) return;
        String now = clock.instant().toString();
        journal.update(id, e -> e.with(now, null, event(now, "execution", Map.of("execution", x))));
        push.accept("execution", Map.of("journalId", id, "execution", x));
    }

    @Override
    public void onCommission(Commission c) {
        String id = executionJournal.get(c.execId());
        if (id == null) return;
        String now = clock.instant().toString();
        journal.update(id, e -> e.with(now, null, event(now, "commission", Map.of("commission", c))));
        push.accept("commission", Map.of("journalId", id, "commission", c));
    }

    @Override
    public void onOrderError(int orderId, int code, String message) {
        String id = journalIds.get(orderId);
        if (id == null) return;
        String now = clock.instant().toString();
        var data = Map.<String, Object>of("code", code, "message", message == null ? "" : message);
        journal.update(id, e -> e.with(now, null, event(now, "error", data)));
        var pushed = new LinkedHashMap<String, Object>(data);
        pushed.put("journalId", id);
        pushed.put("orderId", orderId);
        push.accept("orderError", pushed);
    }

    // --- Helpers ---

    private String newId() {
        byte[] bytes = new byte[3];
        random.nextBytes(bytes);
        return ID_TIME.format(clock.instant()) + "-" + HexFormat.of().formatHex(bytes);
    }

    private static OrderJournal.Event event(String time, String kind, Map<String, Object> data) {
        return new OrderJournal.Event(time, kind, data);
    }

    private static <T> CompletableFuture<T> failed(String message) {
        return CompletableFuture.failedFuture(new IllegalStateException(message));
    }

    private static String messageOf(Throwable t) {
        Throwable cause = t instanceof java.util.concurrent.CompletionException && t.getCause() != null ? t.getCause() : t;
        if (cause instanceof java.util.concurrent.TimeoutException) return "IB Gateway did not answer in time.";
        return cause.getMessage() == null ? cause.getClass().getSimpleName() : cause.getMessage();
    }
}
