package trading.backend.ws;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.List;
import org.junit.jupiter.api.Test;
import trading.backend.orders.OrderTicket;

class OrderHandlersTest {

    private final ObjectMapper json = new ObjectMapper();

    private OrderTicket ticket(String text) throws Exception {
        return OrderHandlers.ticket(json.readTree(text));
    }

    @Test
    void readsASingleContractOrder() throws Exception {
        var t = ticket("{\"action\":\"buy\",\"quantity\":10,\"orderType\":\"lmt\",\"limitPrice\":101.5,\"conId\":265598,\"tradeIdeaId\":\"idea-1\"}");
        assertEquals(new OrderTicket("BUY", 10, "LMT", 101.5, "DAY", 265598, null, "idea-1"), t);
    }

    @Test
    void readsACombo() throws Exception {
        var t = ticket("{\"action\":\"BUY\",\"quantity\":1,\"orderType\":\"LMT\",\"limitPrice\":-1.2,\"timeInForce\":\"GTC\","
                + "\"legs\":[{\"conId\":1,\"action\":\"BUY\",\"ratio\":1},{\"conId\":2,\"action\":\"SELL\",\"ratio\":1}]}");
        assertEquals(List.of(new OrderTicket.Leg(1, "BUY", 1), new OrderTicket.Leg(2, "SELL", 1)), t.legs());
        assertEquals(-1.2, t.limitPrice());
        assertEquals("GTC", t.timeInForce());
    }

    @Test
    void keepsAMarketOrderForTheGuardsToRefuse() throws Exception {
        var t = ticket("{\"action\":\"BUY\",\"quantity\":1,\"orderType\":\"MKT\",\"conId\":1}");
        assertEquals("MKT", t.orderType());
        assertNull(t.limitPrice());
    }

    @Test
    void refusesMalformedRequests() {
        assertThrows(IllegalArgumentException.class, () -> ticket("{\"action\":\"SHORT\",\"quantity\":1,\"conId\":1}"));
        assertThrows(IllegalArgumentException.class, () -> ticket("{\"action\":\"BUY\",\"quantity\":1.5,\"conId\":1}"));
        assertThrows(IllegalArgumentException.class, () -> ticket("{\"action\":\"BUY\",\"quantity\":1}"));
        assertThrows(IllegalArgumentException.class, () -> ticket("{\"action\":\"BUY\",\"quantity\":1,\"conId\":1,\"legs\":[]}"));
        assertThrows(IllegalArgumentException.class, () -> ticket("{\"action\":\"BUY\",\"quantity\":1,\"legs\":[{\"conId\":1,\"action\":\"BUY\",\"ratio\":1}]}"));
        assertThrows(IllegalArgumentException.class, () -> ticket("{\"action\":\"BUY\",\"quantity\":1,\"conId\":1,\"tradeIdeaId\":\"../x\"}"));
    }

    @Test
    void acceptsTheComboBuildersDraft() throws Exception {
        var t = ticket("{\"timeInForce\":\"DAY\",\"combo\":{\"underlying\":{\"conid\":756733,\"symbol\":\"SPY\",\"currency\":\"USD\"},"
                + "\"tradingClass\":\"SPY\",\"multiplier\":100,\"quantity\":2,\"limitPrice\":-1.25,\"cover\":{\"shares\":0,\"cash\":0},"
                + "\"legs\":[{\"conid\":1,\"action\":\"SELL\",\"right\":\"P\",\"strike\":600,\"expiry\":\"2027-01-15\",\"ratio\":1},"
                + "{\"conid\":2,\"action\":\"BUY\",\"right\":\"P\",\"strike\":590,\"expiry\":\"2027-01-15\",\"ratio\":1}]}}");
        assertEquals(new OrderTicket("BUY", 2, "LMT", -1.25, "DAY", null, List.of(new OrderTicket.Leg(1, "SELL", 1), new OrderTicket.Leg(2, "BUY", 1)), null), t);
    }

    @Test
    void aOneLegDraftIsAPlainOptionOrder() throws Exception {
        var sold = ticket("{\"combo\":{\"quantity\":3,\"limitPrice\":-2.5,\"legs\":[{\"conid\":9,\"action\":\"SELL\",\"ratio\":1}]}}");
        assertEquals(new OrderTicket("SELL", 3, "LMT", 2.5, "DAY", 9, null, null), sold);
        var bought = ticket("{\"combo\":{\"quantity\":1,\"limitPrice\":4.0,\"legs\":[{\"conid\":9,\"action\":\"BUY\",\"ratio\":1}]}}");
        assertEquals(new OrderTicket("BUY", 1, "LMT", 4.0, "DAY", 9, null, null), bought);
    }
}
