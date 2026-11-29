package trading.backend.ws;

import static org.junit.jupiter.api.Assertions.assertEquals;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeoutException;
import org.junit.jupiter.api.Test;

class DispatcherTest {

    private final ObjectMapper json = new ObjectMapper();
    private final Dispatcher dispatcher = new Dispatcher(json, Map.of(
            "echo", params -> CompletableFuture.completedFuture(Map.of("got", params.path("value").asText())),
            "slow", params -> CompletableFuture.failedFuture(new TimeoutException()),
            "broken", params -> { throw new IllegalStateException("IB Gateway is not connected."); }));

    private JsonNode reply(String message) throws Exception {
        return json.readTree(dispatcher.handle(message).get());
    }

    @Test
    void repliesWithTheRequestIdAndData() throws Exception {
        var r = reply("{\"id\":\"7\",\"type\":\"echo\",\"params\":{\"value\":\"hi\"}}");
        assertEquals("7", r.get("id").asText());
        assertEquals(true, r.get("ok").asBoolean());
        assertEquals("hi", r.at("/data/got").asText());
    }

    @Test
    void givesEmptyParamsWhenNoneAreSent() throws Exception {
        assertEquals("", reply("{\"id\":\"1\",\"type\":\"echo\"}").at("/data/got").asText());
    }

    @Test
    void refusesUnknownTypesSoOnlyRegisteredRequestsExist() throws Exception {
        var r = reply("{\"id\":\"2\",\"type\":\"placeOrder\"}");
        assertEquals(false, r.get("ok").asBoolean());
        assertEquals("Unknown request type \"placeOrder\".", r.get("error").asText());
    }

    @Test
    void turnsBadInputIntoErrorReplies() throws Exception {
        assertEquals("Not valid JSON.", reply("{nope").get("error").asText());
        assertEquals("A message must be a JSON object.", reply("[1]").get("error").asText());
        assertEquals("A request needs a string \"id\".", reply("{\"type\":\"echo\"}").get("error").asText());
    }

    @Test
    void reportsHandlerFailuresAndTimeoutsAsErrors() throws Exception {
        assertEquals("IB Gateway is not connected.", reply("{\"id\":\"3\",\"type\":\"broken\"}").get("error").asText());
        assertEquals("IB Gateway did not answer in time.", reply("{\"id\":\"4\",\"type\":\"slow\"}").get("error").asText());
    }

    @Test
    void writesEventsWithoutAnId() throws Exception {
        var e = json.readTree(dispatcher.event("status", Map.of("state", "connected")));
        assertEquals("status", e.get("event").asText());
        assertEquals("connected", e.at("/data/state").asText());
        assertEquals(false, e.has("id"));
    }
}
