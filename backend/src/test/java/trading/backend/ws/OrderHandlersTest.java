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
}
