package trading.backend.orders;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class OrderJournalTest {

    @TempDir
    Path dir;

    private static OrderJournal.Entry entry(String id, String createdAt) {
        return new OrderJournal.Entry(OrderJournal.SCHEMA_VERSION, id, createdAt, createdAt, "DU1", "idea-1", "reviewed",
                Fixtures.limit("BUY", 1, 10, Fixtures.AAPL), List.of(Fixtures.stockInfo(Fixtures.AAPL, "AAPL")), null, null, null, null, null,
                List.of(new OrderJournal.Event(createdAt, "review", Map.of())));
    }

    @Test
    void writesOneJsonFilePerReviewAndReadsItBack() throws Exception {
        var journal = new OrderJournal(dir);
        journal.save(entry("20261218-100000-aaaaaa", "2026-12-18T10:00:00Z"));
        var file = dir.resolve("order-journal/20261218-100000-aaaaaa.json");
        assertTrue(Files.exists(file));
        assertTrue(Files.readString(file).contains("\"tradeIdeaId\" : \"idea-1\""));
        var back = journal.get("20261218-100000-aaaaaa");
        assertEquals("idea-1", back.tradeIdeaId());
        assertEquals(Fixtures.AAPL, back.ticket().conId());
        try (var files = Files.list(dir.resolve("order-journal"))) {
            assertEquals(1, files.count(), "no temporary file is left behind");
        }
    }

    @Test
    void updatesAddEventsAndListsNewestFirst() {
        var journal = new OrderJournal(dir);
        journal.save(entry("20261218-100000-aaaaaa", "2026-12-18T10:00:00Z"));
        journal.save(entry("20261218-110000-bbbbbb", "2026-12-18T11:00:00Z"));
        journal.update("20261218-100000-aaaaaa", e -> e.submitted("2026-12-18T10:00:30Z", 7, 21,
                new OrderJournal.Event("2026-12-18T10:00:30Z", "submitted", Map.of("orderId", 7))));
        var updated = journal.get("20261218-100000-aaaaaa");
        assertEquals("submitted", updated.state());
        assertEquals(7, updated.ibOrderId());
        assertEquals(2, updated.events().size());
        assertEquals(List.of("20261218-110000-bbbbbb", "20261218-100000-aaaaaa"), journal.list(10).stream().map(OrderJournal.Entry::id).toList());
        assertEquals(1, journal.list(1).size());
    }

    @Test
    void refusesIdsThatCouldNameAnotherPath() {
        var journal = new OrderJournal(dir);
        assertThrows(IllegalArgumentException.class, () -> journal.get("../ideas"));
        assertNull(journal.get("missing"));
        assertEquals(List.of(), new OrderJournal(dir.resolve("none")).list(5));
    }
}
