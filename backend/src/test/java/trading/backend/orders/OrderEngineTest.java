package trading.backend.orders;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static trading.backend.orders.Fixtures.*;

import java.nio.file.Path;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import trading.backend.ib.ConnectionStatus;
import trading.backend.ib.PortfolioSnapshot;

class OrderEngineTest {

    /** A clock the test moves by hand. */
    static final class TestClock extends Clock {
        Instant now = Instant.parse("2026-12-18T10:00:00Z");

        @Override public ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) { return this; }
        @Override public Instant instant() { return now; }
    }

    /** IB Gateway as the engine sees it, recording what it was asked to send. */
    static final class FakeBroker implements OrderBroker {
        String account = "DU1";
        PortfolioSnapshot snapshot = Fixtures.account(List.of(stock(AAPL, "AAPL", 10)));
        CompletableFuture<WhatIf> whatIfAnswer = CompletableFuture.completedFuture(
                new WhatIf("PreSubmitted", 100.0, 90.0, 0.0, 1000.0, 900.0, "EUR", 1.0, null, null, "USD", null));
        final List<String> sent = new ArrayList<>();
        OrderEvents events;
        int nextId = 10;

        @Override public String accountId() { return account; }
        @Override public int clientId() { return 21; }
        @Override public CompletableFuture<PortfolioSnapshot> account(String id) { return CompletableFuture.completedFuture(snapshot); }
        Double usdInEur = 0.9;
        @Override public CompletableFuture<Double> exchangeRate(String from, String to) {
            sent.add("rate " + from + " " + to);
            return CompletableFuture.completedFuture("USD".equals(from) && "EUR".equals(to) ? usdInEur : null);
        }
        @Override public CompletableFuture<List<ContractInfo>> contracts(List<Integer> conIds) {
            return CompletableFuture.completedFuture(conIds.stream().map(id -> stockInfo(id, "AAPL")).toList());
        }
        @Override public CompletableFuture<List<WorkingOrder>> openOrders() { return CompletableFuture.completedFuture(List.of()); }
        @Override public CompletableFuture<WhatIf> whatIf(OrderTicket t, List<ContractInfo> cs, String a) {
            sent.add("whatIf " + t.action() + " " + t.quantity());
            return whatIfAnswer;
        }
        @Override public int place(OrderTicket t, List<ContractInfo> cs, String a, String ref) {
            sent.add("place " + t.action() + " " + t.quantity() + " " + ref);
            return nextId++;
        }
        @Override public void cancel(int orderId) { sent.add("cancel " + orderId); }
        @Override public void listen(OrderEvents e) { events = e; }
    }

    @TempDir
    Path dir;

    private final TestClock clock = new TestClock();
    private final FakeBroker broker = new FakeBroker();
    private final List<String> pushed = new ArrayList<>();
    private OrderEngine engine;
    private OrderJournal journal;

    @BeforeEach
    void start() {
        journal = new OrderJournal(dir);
        engine = new OrderEngine(broker, LIMIT_5000_EUR, journal, clock, (name, data) -> pushed.add(name));
    }

    private static String failure(CompletableFuture<?> f) {
        var e = assertThrows(ExecutionException.class, f::get);
        return e.getCause().getMessage();
    }

    @Test
    void reviewsThenSubmitsTheSameOrderOnce() throws Exception {
        var review = engine.review(limit("BUY", 10, 100, AAPL)).get();
        assertTrue(review.passed(), review.refusals().toString());
        assertEquals(100.0, review.whatIf().initMarginChange());
        assertEquals(1000.0, review.assessment().maxLoss());
        assertEquals("2026-12-18T10:01:00Z", review.validUntil());
        assertEquals(List.of("whatIf BUY 10"), broker.sent);

        engine.setMode("trading");
        clock.now = clock.now.plusSeconds(30);
        var reply = engine.submit(review.reviewId()).get();
        assertEquals(10, reply.get("orderId"));
        assertEquals("place BUY 10 " + review.reviewId(), broker.sent.get(1));
        var entry = journal.get(review.reviewId());
        assertEquals("submitted", entry.state());
        assertEquals(10, entry.ibOrderId());
        assertEquals(21, entry.clientId());

        assertTrue(failure(engine.submit(review.reviewId())).contains("each review can be submitted once"));
        assertEquals(2, broker.sent.size());
    }

    @Test
    void refusesToSubmitInReadOnlyMode() throws Exception {
        var review = engine.review(limit("BUY", 10, 100, AAPL)).get();
        assertTrue(failure(engine.submit(review.reviewId())).contains("Read-only Mode"));
        assertEquals(1, broker.sent.size());
    }

    @Test
    void refusesToSubmitAReviewOlderThanSixtySeconds() throws Exception {
        var review = engine.review(limit("BUY", 10, 100, AAPL)).get();
        engine.setMode("trading");
        clock.now = clock.now.plus(Duration.ofSeconds(61));
        assertTrue(failure(engine.submit(review.reviewId())).contains("more than 60 seconds old"));
        assertEquals(1, broker.sent.size());
    }

    @Test
    void refusesToSubmitWithoutAPassedWhatIfCheck() throws Exception {
        broker.whatIfAnswer = CompletableFuture.failedFuture(new IllegalStateException("IBKR error 201: Order rejected"));
        var review = engine.review(limit("BUY", 10, 100, AAPL)).get();
        assertFalse(review.passed());
        assertTrue(review.refusals().get(0).contains("201"));
        assertEquals("what-if failed", journal.get(review.reviewId()).state());
        engine.setMode("trading");
        assertTrue(failure(engine.submit(review.reviewId())).contains("No passed Order Review"));
        assertTrue(failure(engine.submit("20261218-100000-ffffff")).contains("No passed Order Review"));
    }

    @Test
    void aRefusedOrderNeverReachesIbkrAndIsJournaled() throws Exception {
        var market = new OrderTicket("BUY", 1, "MKT", null, "DAY", AAPL, null, "idea-7");
        var review = engine.review(market).get();
        assertFalse(review.passed());
        assertTrue(broker.sent.isEmpty());
        var entry = journal.get(review.reviewId());
        assertEquals("refused", entry.state());
        assertEquals("idea-7", entry.tradeIdeaId());
    }

    @Test
    void runsTheGuardsAgainBeforeSubmitting() throws Exception {
        var review = engine.review(limit("SELL", 10, 100, AAPL)).get();
        assertTrue(review.passed(), review.refusals().toString());
        engine.setMode("trading");
        broker.snapshot = Fixtures.account(List.of(stock(AAPL, "AAPL", 5)));
        assertTrue(failure(engine.submit(review.reviewId())).contains("never open a short"));
        assertEquals(1, broker.sent.size());
    }

    @Test
    void locksTheLiveAccount() throws Exception {
        broker.account = "U1234567";
        var review = engine.review(limit("BUY", 1, 100, AAPL)).get();
        assertFalse(review.passed());
        assertTrue(review.refusals().get(0).contains("locked to the Paper Account"));
        assertTrue(broker.sent.isEmpty());
        assertThrows(IllegalStateException.class, () -> engine.setMode("trading"));
        assertFalse(engine.isTrading());
    }

    @Test
    void tradingModeNeedsAnOrderValueLimit() {
        var unlimited = new OrderEngine(broker, OrderSettings.none("No Order Value Limit."), journal, clock, (n, d) -> {});
        var e = assertThrows(IllegalStateException.class, () -> unlimited.setMode("trading"));
        assertEquals("No Order Value Limit.", e.getMessage());
    }

    @Test
    void aLostConnectionEndsTradingModeBeforeSubmit() throws Exception {
        var review = engine.review(limit("BUY", 10, 100, AAPL)).get();
        var connected = ConnectionStatus.initial("127.0.0.1", 4002, "t0").withState("connected", "t1", null).withAccounts(List.of("DU1"));
        engine.onConnection(connected);
        engine.setMode("trading");
        engine.onConnection(connected.withState("lost", "t2", "1100"));
        assertFalse(engine.isTrading());
        assertTrue(pushed.contains("tradingMode"));
        assertTrue(failure(engine.submit(review.reviewId())).contains("Read-only Mode"));
    }

    @Test
    void cancelsOnlyItsOwnOrdersInTradingMode() throws Exception {
        var review = engine.review(limit("BUY", 10, 100, AAPL)).get();
        engine.setMode("trading");
        engine.submit(review.reviewId()).get();
        engine.cancel(review.reviewId()).get();
        assertEquals("cancel 10", broker.sent.get(2));
        engine.setMode("read-only");
        assertTrue(failure(engine.cancel(review.reviewId())).contains("Read-only Mode"));
    }

    @Test
    void journalsStatusChangesExecutionsAndCommissionsAndPushesThem() throws Exception {
        var review = engine.review(limit("BUY", 10, 100, AAPL)).get();
        engine.setMode("trading");
        engine.submit(review.reviewId()).get();
        broker.events.onStatus(new OrderEvents.Status(10, 99, "Submitted", 0, 10, null, null, null));
        broker.events.onStatus(new OrderEvents.Status(10, 99, "Submitted", 0, 10, null, null, null));
        broker.events.onExecution(new OrderEvents.Execution(10, review.reviewId(), "e1", "20261218 10:00:31", AAPL, "AAPL", "BOT", 10, 100, 10, 100, "ISLAND"));
        broker.events.onCommission(new OrderEvents.Commission("e1", 1.0, "USD", null));
        broker.events.onStatus(new OrderEvents.Status(10, 99, "Filled", 10, 0, 100.0, 100.0, null));
        var entry = journal.get(review.reviewId());
        assertEquals("Filled", entry.state());
        assertEquals(99L, entry.permId());
        assertEquals(List.of("review", "submitted", "status", "execution", "commission", "status"), entry.events().stream().map(OrderJournal.Event::kind).toList());
        assertTrue(pushed.containsAll(List.of("orderStatus", "execution", "commission")));
    }

    @Test
    void ignoresOrdersOfOtherClients() {
        broker.events.onStatus(new OrderEvents.Status(3, 1, "Submitted", 0, 1, null, null, null));
        broker.events.onOrderError(3, 201, "rejected");
        assertTrue(pushed.isEmpty());
    }

    @Test
    void rebuildsItsOrderIdsFromTheJournalAfterARestart() throws Exception {
        var review = engine.review(limit("BUY", 10, 100, AAPL)).get();
        engine.setMode("trading");
        engine.submit(review.reviewId()).get();
        var restarted = new OrderEngine(broker, LIMIT_5000_EUR, journal, clock, (n, d) -> pushed.add("after " + n));
        broker.events.onStatus(new OrderEvents.Status(10, 99, "Cancelled", 0, 10, null, null, null));
        assertEquals("Cancelled", journal.get(review.reviewId()).state());
        assertTrue(pushed.contains("after orderStatus"));
        assertFalse(restarted.isTrading(), "a restart begins in Read-only Mode");
    }

    @Test
    void asksForAnExchangeRateTheAccountDoesNotReport() throws Exception {
        broker.snapshot = new PortfolioSnapshot("DU1", "EUR", "12:00", Fixtures.account(List.of()).totals(), Map.of("EUR", 1.0), List.of(), List.of(), List.of());
        var review = engine.review(limit("BUY", 10, 100, AAPL)).get();
        assertTrue(review.passed(), review.refusals().toString());
        assertEquals(900.0, review.assessment().orderValueInLimit());
        assertEquals("rate USD EUR", broker.sent.get(0));
        broker.usdInEur = null;
        var none = engine.review(limit("BUY", 10, 100, AAPL)).get();
        assertTrue(none.refusals().get(0).contains("No exchange rate from USD to EUR"));
    }
}
