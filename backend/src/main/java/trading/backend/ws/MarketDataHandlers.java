package trading.backend.ws;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import trading.backend.ib.IbMarketData;
import trading.backend.ws.Dispatcher.Handler;

/**
 * The request types for market data: Trade Ideas and the Option Chain. Every parameter is checked here before
 * anything reaches IBKR.
 *
 * <pre>
 * search             {"query": "asml"}                          → [Instrument]
 * contracts          {"conIds": [265598]}                       → [Instrument]
 * snapshots          {"conIds": [265598]}                       → [Quote]
 * dailyBars          {"conId": 265598}                          → [DailyBar], two years
 * scan               {"instrument": "STK", "location": "STK.US.MAJOR", "scanCode": "TOP_PERC_GAIN",
 *                     "priceAbove": 5, "avgVolumeAbove": 100000, "rows": 25}  → {rows: [ScanRow], precise}
 * scannerParameters  {}                                         → {instruments, locations, scanTypes}
 * optionParameters   {"underConId": 756733}                     → {underConId, symbol, currency, exchanges, classes}
 * optionContracts    {"underConId": 756733, "tradingClass": "SPY", "expiry": "2026-12-18",
 *                     "strikes": [710, 715, 720]}                → [OptionContract], calls and puts
 * optionSnapshots    {"conIds": [...]}                          → [OptionQuote]
 * </pre>
 */
public final class MarketDataHandlers {

    private static final Pattern CODE = Pattern.compile("[A-Z0-9_.]{1,40}");
    private static final Pattern TRADING_CLASS = Pattern.compile("[A-Z0-9 .]{1,12}");
    private static final Pattern DATE = Pattern.compile("\\d{4}-\\d{2}-\\d{2}");
    private static final int MAX_SCAN_ROWS = 50;

    private MarketDataHandlers() {}

    public static Map<String, Handler> of(IbMarketData market) {
        return Map.of(
                "search", params -> market.search(query(params)),
                "contracts", params -> market.contracts(conIds(params)),
                "snapshots", params -> market.snapshots(conIds(params)),
                "dailyBars", params -> market.dailyBars(conId(params.path("conId"))),
                "scan", params -> market.scan(code(params, "instrument"), code(params, "location"), code(params, "scanCode"),
                        positive(params, "priceAbove"), positive(params, "avgVolumeAbove"), rows(params)),
                "scannerParameters", params -> market.scannerParameters(),
                "optionParameters", params -> market.optionParameters(conId(params.path("underConId"))),
                "optionContracts", params -> market.optionContracts(conId(params.path("underConId")), tradingClass(params), expiry(params), strikes(params)),
                "optionSnapshots", params -> market.optionSnapshots(conIds(params)));
    }

    static String query(JsonNode params) {
        String q = params.path("query").asText("").trim();
        if (q.isEmpty() || q.length() > 64) throw new IllegalArgumentException("Type a ticker or company name (at most 64 characters).");
        return q;
    }

    static List<Integer> conIds(JsonNode params) {
        JsonNode list = params.path("conIds");
        if (!list.isArray() || list.isEmpty() || list.size() > IbMarketData.MAX_CONIDS) {
            throw new IllegalArgumentException("conIds must be a list of 1 to " + IbMarketData.MAX_CONIDS + " contract ids.");
        }
        var out = new ArrayList<Integer>();
        for (JsonNode n : list) out.add(conId(n));
        return out;
    }

    static int conId(JsonNode n) {
        if (!n.canConvertToInt() || !n.isIntegralNumber() || n.asInt() <= 0) throw new IllegalArgumentException("A contract id must be a positive whole number.");
        return n.asInt();
    }

    static String code(JsonNode params, String key) {
        String v = params.path(key).asText("");
        if (!CODE.matcher(v).matches()) throw new IllegalArgumentException(key + " must be an IBKR scanner code such as STK.US.MAJOR.");
        return v;
    }

    static Double positive(JsonNode params, String key) {
        JsonNode n = params.path(key);
        if (n.isMissingNode() || n.isNull()) return null;
        if (!n.isNumber() || !Double.isFinite(n.asDouble()) || n.asDouble() < 0) throw new IllegalArgumentException(key + " must be a positive number.");
        return n.asDouble() > 0 ? n.asDouble() : null;
    }

    static String tradingClass(JsonNode params) {
        String v = params.path("tradingClass").asText("");
        if (!TRADING_CLASS.matcher(v).matches()) throw new IllegalArgumentException("tradingClass must be an IBKR trading class such as SPY.");
        return v;
    }

    static String expiry(JsonNode params) {
        String v = params.path("expiry").asText("");
        if (!DATE.matcher(v).matches()) throw new IllegalArgumentException("expiry must be a date as YYYY-MM-DD.");
        return v;
    }

    static List<Double> strikes(JsonNode params) {
        JsonNode list = params.path("strikes");
        if (!list.isArray() || list.isEmpty() || list.size() > IbMarketData.MAX_STRIKES) {
            throw new IllegalArgumentException("strikes must be a list of 1 to " + IbMarketData.MAX_STRIKES + " strike prices.");
        }
        var out = new ArrayList<Double>();
        for (JsonNode n : list) {
            if (!n.isNumber() || !(n.asDouble() > 0) || !Double.isFinite(n.asDouble())) throw new IllegalArgumentException("A strike must be a positive number.");
            if (!out.contains(n.asDouble())) out.add(n.asDouble());
        }
        return out;
    }

    static int rows(JsonNode params) {
        int rows = params.path("rows").asInt(MAX_SCAN_ROWS);
        return Math.max(1, Math.min(rows, MAX_SCAN_ROWS));
    }
}
