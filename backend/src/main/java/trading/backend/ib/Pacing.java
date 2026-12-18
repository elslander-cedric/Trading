package trading.backend.ib;

import java.util.ArrayDeque;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.function.LongSupplier;
import java.util.function.Supplier;

/**
 * IBKR's pacing limits, kept on this side so IB Gateway never has to refuse a request.
 * A {@link Window} allows at most so many starts per period; a {@link Lane} runs its
 * requests one after the other, each waiting for a slot in its window. A {@link Gate} caps
 * how many requests are open at once, such as snapshots holding a market data line.
 */
final class Pacing {

    private Pacing() {}

    /** At most `max` starts in any `periodMillis`. Times come from `clock`, in milliseconds. */
    static final class Window {
        private final int max;
        private final long periodMillis;
        private final LongSupplier clock;
        private final ArrayDeque<Long> starts = new ArrayDeque<>();

        Window(int max, long periodMillis, LongSupplier clock) {
            this.max = max;
            this.periodMillis = periodMillis;
            this.clock = clock;
        }

        Window(int max, long periodMillis) {
            this(max, periodMillis, System::currentTimeMillis);
        }

        /** Books the next free slot and returns how long to wait for it, in milliseconds. Slots are handed out in order. */
        synchronized long reserve() {
            long now = clock.getAsLong();
            while (!starts.isEmpty() && starts.peekFirst() <= now - periodMillis) starts.pollFirst();
            long at = starts.isEmpty() ? now : Math.max(now, starts.peekLast());
            if (starts.size() >= max) {
                long oldestThatCounts = starts.stream().skip(starts.size() - max).findFirst().orElseThrow();
                at = Math.max(at, oldestThatCounts + periodMillis);
            }
            starts.addLast(at);
            return at - now;
        }
    }

    /** Runs tasks one at a time, in order, each after a slot in `window`. A failed task doesn't stop the next. */
    static final class Lane {
        private final Window window;
        private CompletableFuture<?> tail = CompletableFuture.completedFuture(null);

        Lane(Window window) {
            this.window = window;
        }

        synchronized <T> CompletableFuture<T> submit(Supplier<CompletableFuture<T>> task) {
            CompletableFuture<T> result = tail.handle((ok, failure) -> null)
                    .thenCompose(x -> after(window.reserve()))
                    .thenCompose(x -> task.get());
            tail = result;
            return result;
        }
    }

    /** At most `max` tasks running at once; the rest wait their turn, in order. A failed task frees its place too. */
    static final class Gate {
        private final int max;
        private int running;
        private final ArrayDeque<Runnable> waiting = new ArrayDeque<>();

        Gate(int max) {
            this.max = max;
        }

        <T> CompletableFuture<T> submit(Supplier<CompletableFuture<T>> task) {
            var result = new CompletableFuture<T>();
            Runnable start = () -> {
                CompletableFuture<T> f;
                try {
                    f = task.get();
                } catch (RuntimeException e) {
                    f = CompletableFuture.failedFuture(e);
                }
                f.whenComplete((v, e) -> {
                    release();
                    if (e != null) result.completeExceptionally(e);
                    else result.complete(v);
                });
            };
            boolean now;
            synchronized (this) {
                now = running < max;
                if (now) running++;
                else waiting.addLast(start);
            }
            if (now) start.run();
            return result;
        }

        private void release() {
            Runnable next;
            synchronized (this) {
                next = waiting.pollFirst();
                if (next == null) running--;
            }
            if (next != null) next.run();
        }

        synchronized int running() {
            return running;
        }
    }

    static CompletableFuture<Void> after(long millis) {
        if (millis <= 0) return CompletableFuture.completedFuture(null);
        return CompletableFuture.runAsync(() -> {}, CompletableFuture.delayedExecutor(millis, TimeUnit.MILLISECONDS));
    }
}
