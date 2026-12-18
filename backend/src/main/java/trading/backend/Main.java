package trading.backend;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.atomic.AtomicReference;
import trading.backend.ib.IbConnection;
import trading.backend.ib.News;
import trading.backend.ws.Dispatcher;
import trading.backend.ws.Dispatcher.Handler;
import trading.backend.ws.MarketDataHandlers;
import trading.backend.ws.WsServer;

/**
 * The trading app's backend: one connection to IB Gateway, offered to the Next.js server
 * over a WebSocket on this Mac (ADR 0005).
 */
public final class Main {

    public static void main(String[] args) {
        var config = Config.fromEnv(System.getenv());
        var json = new ObjectMapper();
        var server = new AtomicReference<WsServer>();
        var ib = new IbConnection(config, status -> {
            var ws = server.get();
            if (ws != null) ws.broadcast("status", status);
        });

        Map<String, Handler> handlers = new HashMap<>(Map.of(
                "status", params -> CompletableFuture.completedFuture(ib.status()),
                "time", params -> ib.requests().currentTime().thenApply(seconds -> Map.of("epochSeconds", seconds)),
                "newsProviders", params -> ib.requests().newsProviders(),
                "newsHeadlines", params -> ib.requests().newsHeadlines(News.query(params)),
                "portfolio", params -> ib.requests().account().snapshot(firstAccount(ib))));
        handlers.putAll(MarketDataHandlers.of(ib.marketData()));
        var dispatcher = new Dispatcher(json, handlers);

        var ws = new WsServer(dispatcher);
        server.set(ws);
        ws.start(config.bindHost(), config.port(), () -> dispatcher.event("status", ib.status()));
        ib.start();

        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            ib.stop();
            ws.stop();
        }, "shutdown"));
    }

    /** The Account: the first account the login can see. */
    private static String firstAccount(IbConnection ib) {
        var accounts = ib.status().accounts();
        return accounts.isEmpty() ? null : accounts.get(0);
    }
}
