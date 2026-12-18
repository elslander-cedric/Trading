package trading.backend.ws;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.List;
import org.junit.jupiter.api.Test;

class MarketDataHandlersTest {

    private final ObjectMapper json = new ObjectMapper();

    private JsonNode params(String text) throws Exception {
        return json.readTree(text);
    }

    @Test
    void acceptsContractIdListsUpToTheLimit() throws Exception {
        assertEquals(List.of(1, 265598), MarketDataHandlers.conIds(params("{\"conIds\":[1,265598]}")));
        assertThrows(IllegalArgumentException.class, () -> MarketDataHandlers.conIds(params("{\"conIds\":[]}")));
        assertThrows(IllegalArgumentException.class, () -> MarketDataHandlers.conIds(params("{\"conIds\":[0]}")));
        assertThrows(IllegalArgumentException.class, () -> MarketDataHandlers.conIds(params("{\"conIds\":[1.5]}")));
        assertThrows(IllegalArgumentException.class, () -> MarketDataHandlers.conIds(params("{\"conIds\":[\"1\"]}")));
        var tooMany = "{\"conIds\":[" + "1,".repeat(50) + "1]}";
        assertThrows(IllegalArgumentException.class, () -> MarketDataHandlers.conIds(params(tooMany)));
    }

    @Test
    void checksSearchQueriesAndScannerCodes() throws Exception {
        assertEquals("asml", MarketDataHandlers.query(params("{\"query\":\" asml \"}")));
        assertThrows(IllegalArgumentException.class, () -> MarketDataHandlers.query(params("{\"query\":\"\"}")));
        assertEquals("STK.EU.AEB", MarketDataHandlers.code(params("{\"location\":\"STK.EU.AEB\"}"), "location"));
        assertThrows(IllegalArgumentException.class, () -> MarketDataHandlers.code(params("{\"location\":\"<x>\"}"), "location"));
    }

    @Test
    void treatsZeroOrMissingFiltersAsNoFilterAndCapsRows() throws Exception {
        assertNull(MarketDataHandlers.positive(params("{}"), "priceAbove"));
        assertNull(MarketDataHandlers.positive(params("{\"priceAbove\":0}"), "priceAbove"));
        assertEquals(5.0, MarketDataHandlers.positive(params("{\"priceAbove\":5}"), "priceAbove"));
        assertThrows(IllegalArgumentException.class, () -> MarketDataHandlers.positive(params("{\"priceAbove\":-1}"), "priceAbove"));
        assertEquals(50, MarketDataHandlers.rows(params("{\"rows\":500}")));
        assertEquals(25, MarketDataHandlers.rows(params("{\"rows\":25}")));
    }
}
