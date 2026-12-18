package trading.backend.ib;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;

class NewsTest {

    @Test
    void readsAQueryFromRequestParams() throws Exception {
        var params = new ObjectMapper().readTree("{\"conid\":265598,\"providers\":[\"BRFG\",\"DJNL\"],\"days\":7,\"max\":50}");
        var q = News.query(params);
        assertEquals(new News.Query(265598, List.of("BRFG", "DJNL"), 7, 50), q);
        assertEquals("BRFG+DJNL", News.providerCodes(q));
    }

    @Test
    void refusesQueriesOutsideTheLimits() {
        assertThrows(IllegalArgumentException.class, () -> News.query(0, List.of("BRFG"), 7, 50));
        assertThrows(IllegalArgumentException.class, () -> News.query(1, List.of(), 7, 50));
        assertThrows(IllegalArgumentException.class, () -> News.query(1, List.of("BRFG+DJNL"), 7, 50));
        assertThrows(IllegalArgumentException.class, () -> News.query(1, List.of("BRFG"), 0, 50));
        assertThrows(IllegalArgumentException.class, () -> News.query(1, List.of("BRFG"), 366, 50));
        assertThrows(IllegalArgumentException.class, () -> News.query(1, List.of("BRFG"), 7, 301));
    }

    @Test
    void startsTheGivenNumberOfDaysAgoInUtc() {
        var q = News.query(1, List.of("BRFUPDN"), 90, 50);
        assertEquals("2026-09-19 12:34:56.0", News.oldestOf(q, Instant.parse("2026-12-18T12:34:56.789Z")));
    }

    @Test
    void mapsHeadlinesAndStripsIbkrsMetadata() {
        var h = News.headline("2026-12-17 14:30:00.0", "BRFUPDN", "BRFUPDN$1a2b", "{A:800015:L:en:K:n/a:C:0.97}Apple upgraded to Buy at Example");
        assertEquals(new News.Headline("2026-12-17T14:30:00Z", "BRFUPDN", "BRFUPDN$1a2b", "Apple upgraded to Buy at Example"), h);
        assertEquals("2026-12-17T14:30:00Z", News.headline("2026-12-17 14:30:00", "BRFG", "x", "Plain").time());
        assertEquals("odd", News.headline("odd", "BRFG", "x", "Plain").time());
        assertEquals("Monness Crespi & Hardt upgraded Apple (AAPL) to Buy",
                News.headline("2026-01-30 12:58:25.0", "BRFUPDN", "x", "!Monness Crespi &amp; Hardt upgraded Apple (AAPL) to Buy").headline());
    }

    @Test
    void collectsHeadlinesNewestFirst() {
        var c = new News.Collector();
        c.add(News.headline("2026-12-15 09:00:00.0", "DJNL", "a", "Older"));
        c.add(News.headline("2026-12-17 09:00:00.0", "BRFG", "b", "Newer"));
        var result = c.end(true);
        assertEquals(List.of("Newer", "Older"), result.headlines().stream().map(News.Headline::headline).toList());
        assertEquals(true, result.hasMore());
    }
}
