package trading.backend.ib;

import com.ib.client.ContractDetails;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeSet;

/**
 * IBKR's Option Chain callbacks turned into the app-level JSON the Next.js server receives.
 * Pure: no connection, so it can be tested without IB Gateway.
 */
public final class OptionMapping {

    private OptionMapping() {}

    /**
     * What IBKR lists for an Underlying's Options. `classes` are the SMART-routed trading
     * classes (or, when IBKR gives no SMART row, those of the first exchange); `exchanges` are
     * every exchange IBKR named.
     */
    public record OptionParameters(int underConId, String symbol, String currency, List<String> exchanges, List<OptionClass> classes) {}

    /** One trading class, such as "SPY" or "AAPL": its multiplier, expiries (YYYY-MM-DD, soonest first) and strikes (lowest first). */
    public record OptionClass(String tradingClass, int multiplier, List<String> expirations, List<Double> strikes) {}

    /** One listed Option. `right` is "C" or "P"; `expiry` is YYYY-MM-DD. */
    public record OptionContract(int conId, String symbol, String tradingClass, String expiry, double strike, String right,
            int multiplier, String exchange, String currency) {}

    /**
     * One Option's snapshot. Prices are null when IBKR sent none. `impliedVol` is a fraction
     * (0.25 for 25%). The Greeks are IBKR's model values, per share. `dataType` is "real-time",
     * "frozen", "delayed" or "delayed-frozen".
     */
    public record OptionQuote(int conId, Double bid, Double ask, Double last, Double close, Double impliedVol, Double delta,
            Double gamma, Double vega, Double theta, Double underlyingPrice, String dataType) {}

    /** One row of reqSecDefOptParams' reply, as IBKR sends it. */
    record ParameterRow(String exchange, String tradingClass, String multiplier, Collection<String> expirations, Collection<Double> strikes) {}

    static OptionParameters parameters(int underConId, String symbol, String currency, List<ParameterRow> rows) {
        var exchanges = new TreeSet<String>();
        for (var r : rows) exchanges.add(r.exchange());
        String chosen = exchanges.contains("SMART") ? "SMART" : rows.isEmpty() ? null : rows.get(0).exchange();
        // Two rows for the same trading class (one per exchange) are merged.
        var byClass = new HashMap<String, ParameterRow>();
        var order = new ArrayList<String>();
        for (var r : rows) {
            if (!r.exchange().equals(chosen)) continue;
            if (byClass.putIfAbsent(r.tradingClass(), r) == null) order.add(r.tradingClass());
        }
        var classes = new ArrayList<OptionClass>();
        for (var tc : order) {
            var r = byClass.get(tc);
            var expirations = new TreeSet<String>();
            for (var e : r.expirations()) {
                try {
                    expirations.add(MarketMapping.barDate(e));
                } catch (IllegalArgumentException ignored) {
                    // Not a date IBKR is expected to send; leave it out.
                }
            }
            var strikes = new TreeSet<Double>();
            for (var s : r.strikes()) if (s != null && s > 0 && Double.isFinite(s)) strikes.add(s);
            classes.add(new OptionClass(tc, multiplier(r.multiplier()), List.copyOf(expirations), List.copyOf(strikes)));
        }
        // The class named like the Underlying (the standard one) first, then the busiest.
        classes.sort((a, b) -> {
            boolean aMain = a.tradingClass().equals(symbol), bMain = b.tradingClass().equals(symbol);
            if (aMain != bMain) return aMain ? -1 : 1;
            return Integer.compare(b.expirations().size(), a.expirations().size());
        });
        return new OptionParameters(underConId, symbol, currency, List.copyOf(exchanges), List.copyOf(classes));
    }

    static OptionContract contractOf(ContractDetails d) {
        var c = d.contract();
        return new OptionContract(c.conid(), c.symbol(), c.tradingClass(), MarketMapping.barDate(c.lastTradeDateOrContractMonth()),
                c.strike(), c.getRight(), multiplier(c.multiplier()), c.exchange(), c.currency());
    }

    /** IBKR sends the multiplier as text, "100" for most equity Options. */
    static int multiplier(String text) {
        try {
            int m = (int) Double.parseDouble(text == null ? "" : text.trim());
            return m > 0 ? m : 100;
        } catch (NumberFormatException e) {
            return 100;
        }
    }

    /** IBKR's option computation tick types, in the order their Greeks are preferred: model, last, bid, ask; real-time before delayed. */
    private static final int[] COMPUTATION_ORDER = {13, 83, 12, 82, 10, 80, 11, 81};

    /** Collects one Option snapshot's prices and option computations. */
    static final class OptionQuoteBuilder {
        private final MarketMapping.QuoteBuilder prices = new MarketMapping.QuoteBuilder();
        private final Map<Integer, double[]> computations = new HashMap<>();

        void tick(int field, double price) {
            prices.tick(field, price);
        }

        void dataType(int type) {
            prices.dataType(type);
        }

        void computation(int field, double impliedVol, double delta, double gamma, double vega, double theta, double undPrice) {
            computations.put(field, new double[] {impliedVol, delta, gamma, vega, theta, undPrice});
        }

        /** True once bid and ask are in. */
        boolean hasQuote() {
            var q = prices.build(0);
            return q.bid() != null && q.ask() != null;
        }

        /** True once IBKR's model computation (real-time or delayed) is in. */
        boolean hasModel() {
            return computations.containsKey(13) || computations.containsKey(83);
        }

        OptionQuote build(int conId) {
            var q = prices.build(conId);
            Double iv = null, delta = null, gamma = null, vega = null, theta = null, und = null;
            for (int field : COMPUTATION_ORDER) {
                var c = computations.get(field);
                if (c == null) continue;
                Double d = AccountBook.known(c[1]);
                Double v = AccountBook.known(c[0]);
                if (d != null && Math.abs(d) > 1) d = null;
                if (v != null && v <= 0) v = null;
                if (iv == null) iv = v;
                if (delta == null) delta = d;
                if (gamma == null) gamma = AccountBook.known(c[2]);
                if (vega == null) vega = AccountBook.known(c[3]);
                if (theta == null) theta = AccountBook.known(c[4]);
                if (und == null) und = MarketMapping.price(c[5]);
            }
            return new OptionQuote(conId, q.bid(), q.ask(), q.last(), q.close(), iv, delta, gamma, vega, theta, und, q.dataType());
        }
    }
}
