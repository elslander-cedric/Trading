package trading.backend.ws;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import trading.backend.orders.OrderEngine;
import trading.backend.orders.OrderJournal;
import trading.backend.orders.OrderTicket;
import trading.backend.ws.Dispatcher.Handler;

/**
 * The request types for manual orders (docs/orders-protocol.md). The shape of each request
 * is checked here; whether the order may go is for the guards in the order engine.
 *
 * <pre>
 * tradingMode     {}                                    → TradingModeInfo
 * setTradingMode  {"mode": "trading" | "read-only"}      → TradingModeInfo
 * reviewOrder     {"action": "BUY", "quantity": 10, "orderType": "LMT", "limitPrice": 101.5,
 *                  "timeInForce": "DAY", "conId": 265598 | "legs": [{"conId", "action", "ratio"}],
 *                  "tradeIdeaId": "..."}                → Review
 *                 or {"combo": ComboDraft, "timeInForce": "DAY", "tradeIdeaId": "..."}
 * submitOrder     {"reviewId": "..."}                   → {journalId, orderId, state}
 * cancelOrder     {"journalId": "..."}                  → {journalId, orderId, state}
 * openOrders      {}                                    → [WorkingOrder]
 * orderJournal    {"max": 50}                           → [JournalEntry], newest first
 * </pre>
 */
public final class OrderHandlers {

    private static final int MAX_QUANTITY = 100_000;
    private static final int MAX_RATIO = 10;
    private static final int MAX_JOURNAL = 500;

    private OrderHandlers() {}

    public static Map<String, Handler> of(OrderEngine engine) {
        return Map.of(
                "tradingMode", params -> CompletableFuture.completedFuture(engine.modeInfo()),
                "setTradingMode", params -> CompletableFuture.completedFuture(engine.setMode(params.path("mode").asText(""))),
                "reviewOrder", params -> engine.review(ticket(params)),
                "submitOrder", params -> engine.submit(journalId(params, "reviewId")),
                "cancelOrder", params -> engine.cancel(journalId(params, "journalId")),
                "openOrders", params -> engine.openOrders(),
                "orderJournal", params -> CompletableFuture.completedFuture(engine.journal(Math.max(1, Math.min(params.path("max").asInt(50), MAX_JOURNAL)))));
    }

    /** The order as sent. Order type and limit price are kept as they are, for the guards to judge. */
    static OrderTicket ticket(JsonNode p) {
        if (p.hasNonNull("combo")) return fromDraft(p.get("combo"), p);
        String action = upper(p.path("action"));
        int quantity = wholeNumber(p.path("quantity"), "quantity", MAX_QUANTITY);
        String orderType = p.path("orderType").isTextual() ? p.get("orderType").asText().trim().toUpperCase() : null;
        JsonNode lp = p.path("limitPrice");
        Double limitPrice = lp.isNumber() ? lp.asDouble() : null;
        String tif = timeInForce(p);
        String idea = tradeIdeaId(p);
        boolean hasConId = p.hasNonNull("conId");
        boolean hasLegs = p.hasNonNull("legs");
        if (hasConId == hasLegs) throw new IllegalArgumentException("Give either conId (one contract) or legs (a Combo).");
        if (hasConId) return new OrderTicket(action, quantity, orderType, limitPrice, tif, MarketDataHandlers.conId(p.get("conId")), null, idea);
        JsonNode list = p.get("legs");
        if (!list.isArray() || list.size() < 2 || list.size() > 4) throw new IllegalArgumentException("legs must be a list of 2 to 4 Legs.");
        var legs = new ArrayList<OrderTicket.Leg>();
        for (JsonNode l : list) {
            legs.add(new OrderTicket.Leg(MarketDataHandlers.conId(l.path("conId")), upper(l.path("action")), wholeNumber(l.path("ratio"), "ratio", MAX_RATIO)));
        }
        return new OrderTicket(action, quantity, orderType, limitPrice, tif, null, List.copyOf(legs), idea);
    }

    /**
     * The Combo builder's ComboDraft (src/lib/orders/combo.ts). Its Legs' conids, actions and
     * ratios, its quantity and its limit price make the order, bought as a whole: a positive
     * price is a debit, a negative one a credit. Right, strike, expiry, multiplier and cover
     * are the builder's own view; the guards read them again from IBKR and the Account. A
     * draft is a limit order. One Leg becomes a plain Option order.
     */
    static OrderTicket fromDraft(JsonNode d, JsonNode p) {
        int quantity = wholeNumber(d.path("quantity"), "quantity", MAX_QUANTITY);
        JsonNode lp = p.has("limitPrice") ? p.path("limitPrice") : d.path("limitPrice");
        Double limitPrice = lp.isNumber() ? lp.asDouble() : null;
        String orderType = p.path("orderType").isTextual() ? p.get("orderType").asText().trim().toUpperCase() : "LMT";
        JsonNode list = d.path("legs");
        if (!list.isArray() || list.isEmpty() || list.size() > 4) throw new IllegalArgumentException("A Combo has 1 to 4 Legs.");
        var legs = new ArrayList<OrderTicket.Leg>();
        for (JsonNode l : list) {
            legs.add(new OrderTicket.Leg(MarketDataHandlers.conId(l.path("conid")), upper(l.path("action")), wholeNumber(l.path("ratio"), "ratio", MAX_RATIO)));
        }
        if (legs.size() > 1) return new OrderTicket("BUY", quantity, orderType, limitPrice, timeInForce(p), null, List.copyOf(legs), tradeIdeaId(p));
        // One Leg: sold at a credit is a SELL at a positive price.
        var only = legs.get(0);
        boolean sells = "SELL".equals(only.action());
        Double price = limitPrice == null ? null : (sells ? -limitPrice : limitPrice) / only.ratio();
        return new OrderTicket(only.action(), quantity * only.ratio(), orderType, price, timeInForce(p), only.conId(), null, tradeIdeaId(p));
    }

    private static String timeInForce(JsonNode p) {
        return p.path("timeInForce").isTextual() ? p.get("timeInForce").asText().trim().toUpperCase() : "DAY";
    }

    private static String tradeIdeaId(JsonNode p) {
        if (!p.hasNonNull("tradeIdeaId")) return null;
        String idea = p.get("tradeIdeaId").asText();
        if (!OrderJournal.isId(idea)) throw new IllegalArgumentException("tradeIdeaId must be a Trade Idea id.");
        return idea;
    }

    private static String upper(JsonNode n) {
        String v = n.asText("").trim().toUpperCase();
        if (!v.equals("BUY") && !v.equals("SELL")) throw new IllegalArgumentException("action must be BUY or SELL.");
        return v;
    }

    private static int wholeNumber(JsonNode n, String key, int max) {
        if (!n.isIntegralNumber() || !n.canConvertToInt() || n.asInt() < 1 || n.asInt() > max) {
            throw new IllegalArgumentException(key + " must be a whole number from 1 to " + max + ".");
        }
        return n.asInt();
    }

    private static String journalId(JsonNode p, String key) {
        String id = p.path(key).asText("");
        if (!OrderJournal.isId(id)) throw new IllegalArgumentException(key + " must be an Order Journal id.");
        return id;
    }
}
