package trading.backend.ws;

import io.javalin.Javalin;
import io.javalin.http.ForbiddenResponse;
import io.javalin.websocket.WsContext;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Supplier;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * The WebSocket the Next.js server connects to, at ws://127.0.0.1:{port}/ws. It listens on
 * the loopback interface only, and refuses any connection that carries an Origin header:
 * browsers always send one, the Next.js server does not, so a web page can't reach it.
 */
public final class WsServer {

    private static final Logger log = LoggerFactory.getLogger(WsServer.class);

    private final Dispatcher dispatcher;
    private final Set<WsContext> sessions = ConcurrentHashMap.newKeySet();
    private Javalin app;

    public WsServer(Dispatcher dispatcher) {
        this.dispatcher = dispatcher;
    }

    /** Starts listening. `greeting` is sent to each new connection, so it knows the state at once. */
    public void start(String host, int port, Supplier<String> greeting) {
        app = Javalin.create(config -> {
            config.jetty.host = host;
            config.jetty.port = port;
            config.startup.showJavalinBanner = false;
            config.routes.wsBeforeUpgrade("/ws", ctx -> {
                if (ctx.header("Origin") != null) throw new ForbiddenResponse("Browsers may not connect.");
            });
            config.routes.ws("/ws", ws -> {
                ws.onConnect(ctx -> {
                    ctx.session.setIdleTimeout(java.time.Duration.ZERO);
                    sessions.add(ctx);
                    ctx.send(greeting.get());
                });
                ws.onMessage(ctx -> dispatcher.handle(ctx.message()).thenAccept(reply -> {
                    if (ctx.session.isOpen()) ctx.send(reply);
                }));
                ws.onClose(ctx -> sessions.remove(ctx));
                ws.onError(ctx -> {
                    sessions.remove(ctx);
                    log.warn("WebSocket error", ctx.error());
                });
            });
        }).start();
        log.info("Listening on ws://{}:{}/ws", host, port);
    }

    /** Pushes an event to every connected client. */
    public void broadcast(String name, Object data) {
        String message = dispatcher.event(name, data);
        for (WsContext ctx : sessions) {
            if (ctx.session.isOpen()) ctx.send(message);
        }
    }

    public void stop() {
        if (app != null) app.stop();
    }
}
