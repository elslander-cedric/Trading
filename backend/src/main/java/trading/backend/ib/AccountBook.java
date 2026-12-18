package trading.backend.ib;

import com.ib.client.Contract;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/**
 * Everything IBKR has said about the Account so far, turned into a {@link PortfolioSnapshot}
 * on request. Fed by {@link AccountFeed} from IBKR's callbacks; holds no connection itself,
 * so it can be tested without IB Gateway. Not thread-safe: the feed synchronises.
 */
final class AccountBook {

    private static final String LEDGER = "$LEDGER-";

    /** IBKR's account values, keyed by "key|currency" (currency is "BASE" for totals). */
    private final Map<String, String> values = new HashMap<>();
    private final Map<Integer, Held> held = new LinkedHashMap<>();
    /** Per Position: IBKR's daily P&L and the value it reported alongside, in an unstated currency. */
    private final Map<Integer, double[]> dailyPnl = new HashMap<>();
    private final Map<Integer, Greeks> greeks = new HashMap<>();
    private final Map<Integer, String> marketData = new HashMap<>();
    private final Map<Integer, String> marketDataNotes = new HashMap<>();
    private final Map<Integer, String> stockTypes = new HashMap<>();
    private String baseCurrency;
    private String updatedAt;
    private Double accountDailyPnl;

    private record Held(Contract contract, double quantity, double marketPrice, double marketValue, double averageCost, double unrealizedPnl) {}

    private record Greeks(Double delta, Double gamma, Double theta, Double vega, Double impliedVolatility) {}

    /** What an updatePortfolio callback did to the list of Positions. */
    enum Change { OPENED, UPDATED, CLOSED }

    void accountValue(String key, String value, String currency) {
        // IB Gateway sends the per-currency ledger as "$LEDGER-CashBalance" and so on.
        if (key.startsWith(LEDGER)) key = key.substring(LEDGER.length());
        values.put(key + "|" + currency, value);
        // NetLiquidation comes in the Base Currency only, so it names it.
        if ("NetLiquidation".equals(key) && currency != null && !currency.isBlank()) baseCurrency = currency;
    }

    void accountTime(String time) {
        updatedAt = time;
    }

    Change portfolio(Contract contract, double quantity, double marketPrice, double marketValue, double averageCost, double unrealizedPnl) {
        int conid = contract.conid();
        if (quantity == 0) {
            // IBKR keeps reporting Positions closed during the session, with quantity 0.
            boolean was = held.remove(conid) != null;
            forget(conid);
            return was ? Change.CLOSED : Change.UPDATED;
        }
        boolean isNew = !held.containsKey(conid);
        held.put(conid, new Held(contract, quantity, marketPrice, marketValue, averageCost, unrealizedPnl));
        return isNew ? Change.OPENED : Change.UPDATED;
    }

    boolean holds(int conid) {
        return held.containsKey(conid);
    }

    Contract contractOf(int conid) {
        var h = held.get(conid);
        return h == null ? null : h.contract();
    }

    void accountPnl(double daily) {
        accountDailyPnl = known(daily);
    }

    /**
     * IBKR's docs don't say which currency reqPnLSingle reports in. Its `value` is the
     * Position's market value, so comparing that with the market value from account
     * updates (always the Position's own currency) tells which; see {@link #dailyPnlOf}.
     */
    void positionPnl(int conid, double daily, double value) {
        if (!held.containsKey(conid)) return;
        var d = known(daily);
        var v = known(value);
        if (d == null || v == null) dailyPnl.remove(conid);
        else dailyPnl.put(conid, new double[] {d, v});
    }

    /** IBKR's option model: tick 13, or 83 when the data is delayed. Other computations are ignored. */
    void optionComputation(int conid, int tickType, double impliedVol, double delta, double gamma, double vega, double theta) {
        if (tickType != 13 && tickType != 83) return;
        var d = known(delta);
        var iv = known(impliedVol);
        greeks.put(conid, new Greeks(
                d == null || Math.abs(d) > 1 ? null : d,
                known(gamma),
                known(theta),
                known(vega),
                iv == null || iv < 0 ? null : iv));
    }

    void marketDataType(int conid, int type) {
        marketData.put(conid, switch (type) {
            case 1 -> "live";
            case 2 -> "frozen";
            case 3 -> "delayed";
            case 4 -> "delayed-frozen";
            default -> null;
        });
    }

    void marketDataNote(int conid, String note) {
        marketDataNotes.put(conid, note);
    }

    void stockType(int conid, String type) {
        stockTypes.put(conid, type == null || type.isBlank() ? "UNKNOWN" : type);
    }

    boolean knowsStockType(int conid) {
        return stockTypes.containsKey(conid);
    }

    void clear() {
        values.clear();
        held.clear();
        dailyPnl.clear();
        greeks.clear();
        marketData.clear();
        marketDataNotes.clear();
        baseCurrency = null;
        updatedAt = null;
        accountDailyPnl = null;
        // Stock types never change, so they are kept.
    }

    PortfolioSnapshot snapshot(String accountId, List<PortfolioSnapshot.OpenOrder> openOrders) {
        Map<String, Double> rates = new TreeMap<>();
        Map<String, Double> balances = new TreeMap<>();
        values.forEach((k, v) -> {
            var parts = k.split("\\|", 2);
            if ("BASE".equals(parts[1])) return;
            var n = number(v);
            if (n == null) return;
            if ("ExchangeRate".equals(parts[0])) rates.put(parts[1], n);
            if ("CashBalance".equals(parts[0])) balances.put(parts[1], n);
        });
        // IBKR does not always send a rate for the Base Currency itself.
        if (baseCurrency != null) rates.putIfAbsent(baseCurrency, 1.0);

        List<PortfolioSnapshot.Cash> cash = new ArrayList<>();
        balances.forEach((currency, balance) -> {
            if (balance != 0) cash.add(new PortfolioSnapshot.Cash(currency, balance, rates.get(currency)));
        });

        var totals = new PortfolioSnapshot.Totals(
                value("NetLiquidation", baseCurrency),
                firstKnown(value("CashBalance", "BASE"), value("TotalCashValue", baseCurrency)),
                value("UnrealizedPnL", "BASE"),
                accountDailyPnl,
                value("BuyingPower", baseCurrency),
                value("AvailableFunds", baseCurrency));

        var positions = held.values().stream()
                .map(this::position)
                .sorted(Comparator.comparing(PortfolioSnapshot.Position::conid))
                .toList();
        return new PortfolioSnapshot(accountId, baseCurrency, updatedAt, totals, rates, cash, positions, openOrders);
    }

    private PortfolioSnapshot.Position position(Held h) {
        var c = h.contract();
        int conid = c.conid();
        double multiplier = multiplierOf(c);
        PortfolioSnapshot.Option option = null;
        if ("OPT".equals(c.getSecType()) || "FOP".equals(c.getSecType())) {
            var g = greeks.getOrDefault(conid, new Greeks(null, null, null, null, null));
            var expiry = c.lastTradeDateOrContractMonth();
            option = new PortfolioSnapshot.Option(
                    c.symbol(),
                    expiry == null ? null : expiry.substring(0, Math.min(8, expiry.length())),
                    c.getRight(),
                    c.strike(),
                    g.delta(), g.gamma(), g.theta(), g.vega(), g.impliedVolatility());
        }
        return new PortfolioSnapshot.Position(
                conid,
                c.symbol(),
                c.localSymbol(),
                c.getSecType(),
                "STK".equals(c.getSecType()) ? stockTypes.get(conid) : null,
                c.currency(),
                c.primaryExch() == null || c.primaryExch().isBlank() ? c.exchange() : c.primaryExch(),
                h.quantity(),
                h.marketPrice(),
                h.marketValue(),
                h.averageCost() / multiplier,
                multiplier,
                h.unrealizedPnl(),
                dailyPnlOf(h, rate(c.currency())),
                option,
                marketData.get(conid),
                marketDataNotes.get(conid));
    }

    /** Daily P&L in the Position's own currency, or null when IBKR's figure can't be placed. */
    private Double dailyPnlOf(Held h, Double rate) {
        var reported = dailyPnl.get(h.contract().conid());
        if (reported == null) return null;
        double daily = reported[0], value = reported[1];
        if (close(value, h.marketValue())) return daily;
        if (rate != null && rate != 0 && close(value, h.marketValue() * rate)) return daily / rate;
        return null;
    }

    private static boolean close(double a, double b) {
        return Math.abs(a - b) <= Math.max(1, 0.01 * Math.abs(b));
    }

    private Double rate(String currency) {
        if (currency != null && currency.equals(baseCurrency)) return 1.0;
        return number(values.get("ExchangeRate|" + currency));
    }

    private void forget(int conid) {
        dailyPnl.remove(conid);
        greeks.remove(conid);
        marketData.remove(conid);
        marketDataNotes.remove(conid);
    }

    private Double value(String key, String currency) {
        return currency == null ? null : number(values.get(key + "|" + currency));
    }

    static double multiplierOf(Contract c) {
        var m = number(c.multiplier());
        return m == null || m <= 0 ? 1 : m;
    }

    private static Double firstKnown(Double a, Double b) {
        return a != null ? a : b;
    }

    private static Double number(String s) {
        if (s == null || s.isBlank()) return null;
        try {
            return known(Double.parseDouble(s.trim()));
        } catch (NumberFormatException e) {
            return null;
        }
    }

    /** IBKR marks "no value" with Double.MAX_VALUE. */
    static Double known(double v) {
        return Double.isNaN(v) || Double.isInfinite(v) || v == Double.MAX_VALUE || v == -Double.MAX_VALUE ? null : v;
    }
}
