package trading.backend.orders;

import java.io.IOException;
import java.io.Reader;
import java.nio.file.Files;
import java.nio.file.NoSuchFileException;
import java.nio.file.Path;
import java.util.Map;
import java.util.Properties;
import java.util.TreeMap;
import java.util.regex.Pattern;

/**
 * The order guards' settings, from `orders.properties` in the data folder (ADR 0003, ADR 0007).
 * They are read once, at start: raising the Order Value Limit takes an edit and a restart,
 * never a click. A missing file, or a missing or unreadable limit, means no limit, and then
 * every order is refused.
 *
 * <pre>
 * orderValueLimit=5000
 * orderValueLimitCurrency=EUR
 * orderValueLimit.USD=5500
 * allowLiveAccount=false
 * </pre>
 *
 * An order in a currency with its own limit (`orderValueLimit.USD`) is held to that, with no
 * conversion. Any other order is converted to the main limit's currency at IBKR's rate, and
 * refused when IBKR has none: it gives rates only for currencies the Account holds, and a
 * forex quote needs market data the account may not have.
 *
 * @param orderValueLimit  the most one order may be worth, and the most its Max Loss may be;
 *                         null when not set
 * @param limitCurrency    the currency of that limit, e.g. EUR
 * @param allowLiveAccount true only when the file says so: lifts the live-account lock
 * @param problem          why the limit is missing, for the error message; null when it is set
 * @param currencyLimits   limits for orders in one currency, by currency
 */
public record OrderSettings(Double orderValueLimit, String limitCurrency, boolean allowLiveAccount, String problem, Map<String, Double> currencyLimits) {

    public OrderSettings(Double orderValueLimit, String limitCurrency, boolean allowLiveAccount, String problem) {
        this(orderValueLimit, limitCurrency, allowLiveAccount, problem, Map.of());
    }

    public static final String FILE_NAME = "orders.properties";
    private static final Pattern CURRENCY = Pattern.compile("[A-Z]{3}");

    public static OrderSettings none(String problem) {
        return new OrderSettings(null, null, false, problem);
    }

    /** Reads `orders.properties` from the data folder. Never fails: problems become "no limit". */
    public static OrderSettings load(Path dataDir) {
        var file = dataDir.resolve(FILE_NAME);
        var props = new Properties();
        try (Reader reader = Files.newBufferedReader(file)) {
            props.load(reader);
        } catch (NoSuchFileException e) {
            return none("No Order Value Limit: " + file + " does not exist.");
        } catch (IOException | IllegalArgumentException e) {
            return none("No Order Value Limit: " + file + " could not be read (" + e.getMessage() + ").");
        }
        return parse(props, file.toString());
    }

    static OrderSettings parse(Properties props, String source) {
        boolean live = "true".equalsIgnoreCase(props.getProperty("allowLiveAccount", "false").trim());
        String raw = props.getProperty("orderValueLimit");
        String currency = props.getProperty("orderValueLimitCurrency", "").trim().toUpperCase();
        if (raw == null || raw.isBlank()) return new OrderSettings(null, null, live, "No Order Value Limit: set orderValueLimit in " + source + ".");
        double limit;
        try {
            limit = Double.parseDouble(raw.trim());
        } catch (NumberFormatException e) {
            return new OrderSettings(null, null, live, "No Order Value Limit: orderValueLimit in " + source + " is not a number.");
        }
        if (!Double.isFinite(limit) || limit <= 0) {
            return new OrderSettings(null, null, live, "No Order Value Limit: orderValueLimit in " + source + " must be above 0.");
        }
        if (!CURRENCY.matcher(currency).matches()) {
            return new OrderSettings(null, null, live, "No Order Value Limit: set orderValueLimitCurrency (such as EUR) in " + source + ".");
        }
        var perCurrency = new TreeMap<String, Double>();
        for (var key : props.stringPropertyNames()) {
            if (!key.startsWith("orderValueLimit.")) continue;
            String ccy = key.substring("orderValueLimit.".length()).toUpperCase();
            try {
                double v = Double.parseDouble(props.getProperty(key).trim());
                if (CURRENCY.matcher(ccy).matches() && Double.isFinite(v) && v > 0) perCurrency.put(ccy, v);
            } catch (NumberFormatException e) {
                // An unreadable per-currency limit is left out: that currency falls back to the main limit.
            }
        }
        perCurrency.put(currency, limit);
        return new OrderSettings(limit, currency, live, null, Map.copyOf(perCurrency));
    }

    /** The limit for an order in `currency`, and the currency it is in. Null when there is no limit at all. */
    public Map.Entry<String, Double> limitFor(String currency) {
        if (orderValueLimit == null) return null;
        Double own = currencyLimits.get(currency);
        return own != null ? Map.entry(currency, own) : Map.entry(limitCurrency, orderValueLimit);
    }
}
