package trading.backend.orders;

import java.io.IOException;
import java.io.Reader;
import java.nio.file.Files;
import java.nio.file.NoSuchFileException;
import java.nio.file.Path;
import java.util.Properties;
import java.util.regex.Pattern;

/**
 * The order guards' settings, from `orders.properties` in the data folder (ADR 0003, ADR 0006).
 * They are read once, at start: raising the Order Value Limit takes an edit and a restart,
 * never a click. A missing file, or a missing or unreadable limit, means no limit, and then
 * every order is refused.
 *
 * <pre>
 * orderValueLimit=5000
 * orderValueLimitCurrency=EUR
 * allowLiveAccount=false
 * </pre>
 *
 * @param orderValueLimit  the most one order may be worth, and the most its Max Loss may be;
 *                         null when not set
 * @param limitCurrency    the currency of that limit, e.g. EUR
 * @param allowLiveAccount true only when the file says so: lifts the live-account lock
 * @param problem          why the limit is missing, for the error message; null when it is set
 */
public record OrderSettings(Double orderValueLimit, String limitCurrency, boolean allowLiveAccount, String problem) {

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
        return new OrderSettings(limit, currency, live, null);
    }
}
