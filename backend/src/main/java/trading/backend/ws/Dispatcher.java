package trading.backend.ws;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.function.Function;

/**
 * The WebSocket message protocol, without the network. Every message is one JSON object.
 *
 * <pre>
 * request  {"id": "7", "type": "status", "params": {...}}
 * reply    {"id": "7", "ok": true, "data": {...}}   or   {"id": "7", "ok": false, "error": "..."}
 * event    {"event": "status", "data": {...}}       (pushed by the service, no id)
 * </pre>
 *
 * Only the request types registered here exist; anything else gets an error reply.
 */
public final class Dispatcher {

    /** Handles one request type. Receives the request's params (an empty object when absent). */
    public interface Handler extends Function<JsonNode, CompletableFuture<?>> {}

    private final ObjectMapper json;
    private final Map<String, Handler> handlers;

    public Dispatcher(ObjectMapper json, Map<String, Handler> handlers) {
        this.json = json;
        this.handlers = Map.copyOf(handlers);
    }

    /** Turns one incoming message into its reply. Never fails: problems become error replies. */
    public CompletableFuture<String> handle(String message) {
        JsonNode request;
        try {
            request = json.readTree(message);
        } catch (Exception e) {
            return CompletableFuture.completedFuture(error(null, "Not valid JSON."));
        }
        if (request == null || !request.isObject()) return CompletableFuture.completedFuture(error(null, "A message must be a JSON object."));
        String id = request.path("id").isTextual() ? request.get("id").asText() : null;
        if (id == null) return CompletableFuture.completedFuture(error(null, "A request needs a string \"id\"."));
        String type = request.path("type").asText("");
        Handler handler = handlers.get(type);
        if (handler == null) return CompletableFuture.completedFuture(error(id, "Unknown request type \"" + type + "\"."));
        JsonNode params = request.path("params").isObject() ? request.get("params") : json.createObjectNode();

        CompletableFuture<?> result;
        try {
            result = handler.apply(params);
        } catch (RuntimeException e) {
            result = CompletableFuture.failedFuture(e);
        }
        return result.handle((data, failure) -> failure == null ? ok(id, data) : error(id, messageOf(failure)));
    }

    public String event(String name, Object data) {
        ObjectNode node = json.createObjectNode();
        node.put("event", name);
        node.set("data", json.valueToTree(data));
        return node.toString();
    }

    private String ok(String id, Object data) {
        ObjectNode node = json.createObjectNode();
        node.put("id", id);
        node.put("ok", true);
        node.set("data", json.valueToTree(data));
        return node.toString();
    }

    private String error(String id, String message) {
        ObjectNode node = json.createObjectNode();
        if (id == null) node.putNull("id");
        else node.put("id", id);
        node.put("ok", false);
        node.put("error", message);
        return node.toString();
    }

    private static String messageOf(Throwable failure) {
        Throwable cause = failure instanceof CompletionException && failure.getCause() != null ? failure.getCause() : failure;
        if (cause instanceof java.util.concurrent.TimeoutException) return "IB Gateway did not answer in time.";
        return cause.getMessage() == null ? cause.getClass().getSimpleName() : cause.getMessage();
    }
}
