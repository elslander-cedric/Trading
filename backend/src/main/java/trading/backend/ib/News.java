package trading.backend.ib;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

/**
 * IBKR news as the app sees it: the providers the account has, and headlines for one
 * contract. Headlines only; article bodies are never fetched. Pure functions, so the
 * mapping is tested without IB Gateway.
 */
public final class News {

    /** A news provider the account can read, e.g. {@code BRFUPDN} "Briefing.com Analyst Actions". */
    public record Provider(String code, String name) {}

    /**
     * One headline.
     *
     * @param time      ISO time in UTC
     * @param provider  the provider code, e.g. "BRFG"
     * @param articleId IBKR's id for the article, kept so it could be opened later
     */
    public record Headline(String time, String provider, String articleId, String headline) {}

    /** Newest first. `hasMore` is true when IBKR had more than the requested number. */
    public record Headlines(List<Headline> headlines, boolean hasMore) {}

    /** What the app may ask for: one contract, some providers, the last few days. */
    public record Query(int conid, List<String> providers, int days, int max) {}

    public static final int MAX_DAYS = 365;
    /** IBKR's own cap on totalResults. */
    public static final int MAX_RESULTS = 300;

    private static final Pattern PROVIDER = Pattern.compile("[A-Z0-9]{2,12}");
    /** IBKR puts metadata before some headlines, such as "{A:800015:L:en:K:n/a:C:0.97}". */
    private static final Pattern METADATA = Pattern.compile("^\\{[^}]*}\\s*");
    private static final DateTimeFormatter IB_TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss[.S]");
    private static final DateTimeFormatter IB_START = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss'.0'");

    private News() {}

    /** Reads a request's params: {"conid": 265598, "providers": ["BRFG", "DJNL"], "days": 7, "max": 50}. */
    public static Query query(JsonNode params) {
        var providers = new ArrayList<String>();
        params.path("providers").forEach(p -> providers.add(p.asText("")));
        return query(params.path("conid").asInt(0), providers, params.path("days").asInt(0), params.path("max").asInt(MAX_RESULTS));
    }

    public static Query query(int conid, List<String> providers, int days, int max) {
        if (conid <= 0) throw new IllegalArgumentException("A news request needs a contract id (conid).");
        if (providers.isEmpty()) throw new IllegalArgumentException("A news request needs at least one provider.");
        for (var p : providers) {
            if (!PROVIDER.matcher(p).matches()) throw new IllegalArgumentException("Not a news provider code: \"" + p + "\".");
        }
        if (days < 1 || days > MAX_DAYS) throw new IllegalArgumentException("Days must be between 1 and " + MAX_DAYS + ".");
        if (max < 1 || max > MAX_RESULTS) throw new IllegalArgumentException("Max must be between 1 and " + MAX_RESULTS + ".");
        return new Query(conid, List.copyOf(providers), days, max);
    }

    /** IBKR's providers parameter: codes joined with "+". */
    public static String providerCodes(Query q) {
        return String.join("+", q.providers());
    }

    /**
     * The oldest moment for "the last `days` days", in UTC, as IBKR's endDateTime. Despite the
     * names, IB Gateway reads startDateTime as "headlines up to this moment" and endDateTime as
     * "headlines from this moment up to now", as IBKR's own API demo labels them. Checked live
     * on 2026-12-18: with both set, or the window in startDateTime, it ignores the window.
     */
    public static String oldestOf(Query q, Instant now) {
        return IB_START.format(LocalDateTime.ofInstant(now.minusSeconds(q.days() * 86_400L), ZoneOffset.UTC));
    }

    /** Maps one historicalNews callback. IBKR's time is UTC without a zone, e.g. "2026-12-17 14:30:00.0". */
    public static Headline headline(String time, String provider, String articleId, String text) {
        return new Headline(isoTime(time), provider, articleId, cleanText(text));
    }

    /** Drops IBKR's metadata and Briefing.com's leading "!" marker, and decodes the HTML entities headlines carry. */
    static String cleanText(String text) {
        var s = METADATA.matcher(text == null ? "" : text).replaceFirst("").trim();
        if (s.startsWith("!")) s = s.substring(1).trim();
        return s.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&#39;", "'").replace("&apos;", "'").replace("&amp;", "&");
    }

    static String isoTime(String ibTime) {
        if (ibTime == null || ibTime.isBlank()) return null;
        try {
            return LocalDateTime.parse(ibTime.trim(), IB_TIME).toInstant(ZoneOffset.UTC).toString();
        } catch (DateTimeParseException e) {
            return ibTime;
        }
    }

    /** Collects one request's headlines until IBKR sends the end. */
    static final class Collector {
        private final List<Headline> headlines = new ArrayList<>();

        void add(Headline h) {
            headlines.add(h);
        }

        Headlines end(boolean hasMore) {
            var sorted = new ArrayList<>(headlines);
            sorted.sort((a, b) -> String.valueOf(b.time()).compareTo(String.valueOf(a.time())));
            return new Headlines(List.copyOf(sorted), hasMore);
        }
    }
}
