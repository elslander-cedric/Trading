package trading.backend.ws;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import trading.backend.ib.IbMarketData;
import trading.backend.ws.Dispatcher.Handler;

/**
 * The request types for Trade Ideas' market data. Every parameter is checked here before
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
 * </pre>
 */
public final class MarketDataHandlers {

    private static final Pattern CODE = Pattern.compile("[A-Z0-9_.]{1,40}");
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
                "scannerParameters", params -> market.scannerParameters());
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

    static int rows(JsonNode params) {
        int rows = params.path("rows").asInt(MAX_SCAN_ROWS);
        return Math.max(1, Math.min(rows, MAX_SCAN_ROWS));
    }
}
