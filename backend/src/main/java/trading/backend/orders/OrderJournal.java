package trading.backend.orders;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.NoSuchFileException;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.function.UnaryOperator;
import java.util.regex.Pattern;
import java.util.stream.Stream;

/**
 * The Order Journal: one JSON file per Order Review in `order-journal/` in the data folder
 * (ADR 0003), written by the backend. A review that was refused stays as a record too. Once
 * submitted, the same file collects the order's status changes, Executions, commissions,
 * errors and cancel. Each write goes to a temporary file that is then renamed.
 */
public final class OrderJournal {

    public static final int SCHEMA_VERSION = 1;
    public static final String FOLDER = "order-journal";
    private static final Pattern ID = Pattern.compile("[A-Za-z0-9-]{1,64}");

    /**
     * One Order Review and, if submitted, everything that happened to the order since.
     *
     * @param state       refused, what-if failed, reviewed, submitted, or IBKR's latest order
     *                    status (PreSubmitted, Submitted, Filled, Cancelled, Inactive, ...)
     * @param tradeIdeaId the Trade Idea the order came from, if any
     * @param ibOrderId   IBKR's order id, once submitted, for the API client `clientId`
     */
    public record Entry(
            int schemaVersion,
            String id,
            String createdAt,
            String updatedAt,
            String account,
            String tradeIdeaId,
            String state,
            OrderTicket ticket,
            List<ContractInfo> contracts,
            OrderGuards.Assessment assessment,
            WhatIf whatIf,
            Integer ibOrderId,
            Long permId,
            Integer clientId,
            List<Event> events) {

        public Entry with(String now, String newState, Event event) {
            var all = new ArrayList<>(events);
            if (event != null) all.add(event);
            return new Entry(schemaVersion, id, createdAt, now, account, tradeIdeaId, newState == null ? state : newState,
                    ticket, contracts, assessment, whatIf, ibOrderId, permId, clientId, List.copyOf(all));
        }

        public Entry submitted(String now, int orderId, int client, Event event) {
            return new Entry(schemaVersion, id, createdAt, now, account, tradeIdeaId, "submitted", ticket, contracts, assessment, whatIf,
                    orderId, permId, client, append(event));
        }

        public Entry withPermId(long newPermId) {
            return new Entry(schemaVersion, id, createdAt, updatedAt, account, tradeIdeaId, state, ticket, contracts, assessment, whatIf,
                    ibOrderId, newPermId, clientId, events);
        }

        private List<Event> append(Event event) {
            var all = new ArrayList<>(events);
            all.add(event);
            return List.copyOf(all);
        }
    }

    /**
     * One thing that happened: review, refused, what-if failed, submitted, status, execution,
     * commission, error, cancel requested.
     */
    public record Event(String time, String kind, Map<String, Object> data) {}

    private final Path dir;
    private final ObjectMapper json = new ObjectMapper()
            .enable(SerializationFeature.INDENT_OUTPUT)
            .disable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES);

    public OrderJournal(Path dataDir) {
        this.dir = dataDir.resolve(FOLDER);
    }

    public static boolean isId(String id) {
        return id != null && ID.matcher(id).matches();
    }

    public synchronized void save(Entry entry) {
        var file = fileOf(entry.id());
        try {
            Files.createDirectories(dir);
            var temp = dir.resolve(entry.id() + ".json." + ProcessHandle.current().pid() + "." + System.nanoTime() + ".tmp");
            Files.write(temp, (json.writeValueAsString(entry) + "\n").getBytes(java.nio.charset.StandardCharsets.UTF_8));
            Files.move(temp, file, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        } catch (IOException e) {
            throw new UncheckedIOException("Could not write the Order Journal entry " + entry.id() + ".", e);
        }
    }

    public synchronized Entry get(String id) {
        try {
            return json.readValue(Files.readString(fileOf(id)), Entry.class);
        } catch (NoSuchFileException e) {
            return null;
        } catch (IOException e) {
            throw new UncheckedIOException("Could not read the Order Journal entry " + id + ".", e);
        }
    }

    /** Reads, changes and writes one entry. Returns the new entry, or null when there is none. */
    public synchronized Entry update(String id, UnaryOperator<Entry> change) {
        var entry = get(id);
        if (entry == null) return null;
        var next = change.apply(entry);
        if (next != entry) save(next);
        return next;
    }

    /** The newest entries first, at most `max`. */
    public synchronized List<Entry> list(int max) {
        if (!Files.isDirectory(dir)) return List.of();
        try (Stream<Path> files = Files.list(dir)) {
            return files.filter(f -> f.getFileName().toString().endsWith(".json"))
                    .map(f -> get(f.getFileName().toString().replaceAll("\\.json$", "")))
                    .filter(e -> e != null)
                    .sorted(Comparator.comparing(Entry::createdAt).reversed())
                    .limit(max)
                    .toList();
        } catch (IOException e) {
            throw new UncheckedIOException("Could not list the Order Journal.", e);
        }
    }

    private Path fileOf(String id) {
        if (!isId(id)) throw new IllegalArgumentException("Not an Order Journal id: " + id);
        return dir.resolve(id + ".json");
    }
}
