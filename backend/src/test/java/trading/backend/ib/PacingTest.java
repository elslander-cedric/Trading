package trading.backend.ib;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.util.ArrayList;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.Test;

class PacingTest {

    @Test
    void aWindowLetsMaxThroughAtOnceThenWaitsForTheOldestToAgeOut() {
        var now = new AtomicLong(0);
        var window = new Pacing.Window(2, 1_000, now::get);
        assertEquals(0, window.reserve());
        assertEquals(0, window.reserve());
        assertEquals(1_000, window.reserve());
        assertEquals(1_000, window.reserve());
        now.set(1_500);
        // The two slots at 1000 still count until 2000.
        assertEquals(500, window.reserve());
        now.set(10_000);
        assertEquals(0, window.reserve());
    }

    @Test
    void historyPacingAllowsSixtyInTenMinutes() {
        var now = new AtomicLong(0);
        var window = new Pacing.Window(60, 600_000, now::get);
        for (int i = 0; i < 60; i++) assertEquals(0, window.reserve());
        assertEquals(600_000, window.reserve());
    }

    @Test
    void aLaneRunsTasksInOrderOneAtATimeAndSurvivesFailures() throws Exception {
        var lane = new Pacing.Lane(new Pacing.Window(100, 1_000));
        var order = new ArrayList<String>();
        var first = new CompletableFuture<String>();
        var a = lane.submit(() -> { order.add("a"); return first; });
        var b = lane.submit(() -> { order.add("b"); return CompletableFuture.<String>failedFuture(new IllegalStateException("no")); });
        var c = lane.submit(() -> { order.add("c"); return CompletableFuture.completedFuture("c"); });
        assertEquals(java.util.List.of("a"), order);
        first.complete("a");
        assertEquals("c", c.get());
        assertEquals("a", a.get());
        assertEquals(true, b.isCompletedExceptionally());
        assertEquals(java.util.List.of("a", "b", "c"), order);
    }

    @Test
    void aGateKeepsAtMostMaxOpenAndStartsTheNextWhenOneEnds() {
        var gate = new Pacing.Gate(2);
        var open = new ArrayList<CompletableFuture<String>>();
        var results = new ArrayList<CompletableFuture<String>>();
        for (int i = 0; i < 4; i++) {
            results.add(gate.submit(() -> {
                var f = new CompletableFuture<String>();
                open.add(f);
                return f;
            }));
        }
        assertEquals(2, open.size());
        assertEquals(2, gate.running());
        open.get(0).complete("a");
        assertEquals("a", results.get(0).join());
        assertEquals(3, open.size());
        open.get(1).completeExceptionally(new IllegalStateException("no data"));
        assertEquals(true, results.get(1).isCompletedExceptionally());
        assertEquals(4, open.size());
        open.get(2).complete("c");
        open.get(3).complete("d");
        assertEquals(0, gate.running());
    }
}
