package trading.backend.orders;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import trading.backend.ib.PortfolioSnapshot;

/**
 * The hard order guards of ADR 0002, as plain checks with no connection, so each one is
 * unit-tested. {@link #assess} says what an order is worth, what it can lose and every reason
 * to refuse it; {@link #accountRefusal} is the live-account lock (ADR 0006).
 *
 * <ul>
 *   <li>Limit orders only: the order type must be LMT, with a limit price.</li>
 *   <li>Defined Risk only. A Stock or ETF buy can lose limit × quantity. A Stock or ETF sell
 *       may only reduce a Position, never open a short. A single Option bought can lose its
 *       premium; one sold must be a covered call (shares held) or a cash-secured put (cash
 *       held). A Combo's Legs must be Options on one Underlying with one expiry, with no
 *       naked short; its Max Loss comes from the payoff at expiry.</li>
 *   <li>Order Value Limit: both the order's value and its Max Loss must be within it. Without
 *       a limit, every order is refused.</li>
 * </ul>
 */
public final class OrderGuards {

    static final Set<String> ACTIONS = Set.of("BUY", "SELL");
    static final Set<String> TIMES_IN_FORCE = Set.of("DAY", "GTC");
    private static final int MAX_LEGS = 4;

    private OrderGuards() {}

    /**
     * What the guards found.
     *
     * @param kind               stock buy, stock sell, long option, covered call, cash-secured put or combo
     * @param currency           the currency of the contract, in which value and Max Loss are given
     * @param orderValue         the Order Value Limit's measure: limit × quantity for Stocks and
     *                           ETFs, the premium for bought Options, the Max Loss for sold
     *                           Options and Combos
     * @param maxLoss            null when it has no bound
     * @param orderValueInLimit  `orderValue` in the limit's currency, null when it can't be converted
     * @param maxLossInLimit     `maxLoss` in the limit's currency
     * @param refusals           every reason to refuse; empty when the order may go to a What-if Check
     */
    public record Assessment(
            String kind,
            String description,
            String currency,
            Double orderValue,
            Double maxLoss,
            Double orderValueLimit,
            String limitCurrency,
            Double orderValueInLimit,
            Double maxLossInLimit,
            List<String> refusals) {

        public boolean passed() {
            return refusals.isEmpty();
        }
    }

    /** IBKR's paper accounts start with "D" (DU..., DF...); live ones with "U" and others. */
    public static boolean isPaperAccount(String accountId) {
        return accountId != null && accountId.startsWith("D");
    }

    /** The live-account lock: why orders are refused on this account, or null when they may go. */
    public static String accountRefusal(String accountId, OrderSettings settings) {
        if (accountId == null || accountId.isBlank()) return "IB Gateway has not named the Account yet.";
        if (isPaperAccount(accountId) || settings.allowLiveAccount()) return null;
        return "Orders are locked to the Paper Account in this build phase: " + accountId
                + " is a live account, and allowLiveAccount is not set in " + OrderSettings.FILE_NAME + " (ADR 0006).";
    }

    /**
     * Checks one order against the Account. `contracts` holds the details of `ticket.conIds()`,
     * in the same order; `working` lists orders still working at IBKR.
     */
    public static Assessment assess(OrderTicket ticket, List<ContractInfo> contracts, PortfolioSnapshot account,
            List<WorkingOrder> working, OrderSettings settings) {
        var refusals = new ArrayList<String>();
        if (!"LMT".equals(ticket.orderType())) {
            refusals.add("Limit orders only: " + (ticket.orderType() == null ? "an order without a type" : "a " + ticket.orderType() + " order") + " is refused.");
        }
        Double limit = ticket.limitPrice();
        if (limit == null || !Double.isFinite(limit)) {
            refusals.add("Limit orders only: the order has no limit price.");
            limit = null;
        } else if (!ticket.isCombo() && limit <= 0) {
            refusals.add("The limit price must be above 0.");
        }
        if (!ACTIONS.contains(ticket.action())) refusals.add("The action must be BUY or SELL.");
        if (ticket.quantity() <= 0) refusals.add("The quantity must be at least 1.");
        if (!TIMES_IN_FORCE.contains(ticket.timeInForce())) refusals.add("Time in force must be DAY or GTC.");
        if (settings.orderValueLimit() == null) refusals.add(settings.problem() == null ? "No Order Value Limit is set." : settings.problem());

        Risk risk = contracts.isEmpty()
                ? Risk.refused("IBKR knows no such contract.")
                : ticket.isCombo()
                        ? combo(ticket, contracts, limit)
                        : single(ticket, contracts.get(0), limit, account, working);
        refusals.addAll(risk.refusals);

        String currency = contracts.isEmpty() ? null : contracts.get(0).currency();
        Double valueInLimit = null, lossInLimit = null;
        if (settings.orderValueLimit() != null && currency != null && (risk.value != null || risk.maxLoss != null)) {
            Double rate = rate(account, currency, settings.limitCurrency());
            if (rate == null) {
                refusals.add("No exchange rate from " + currency + " to " + settings.limitCurrency() + " yet, so the Order Value Limit can't be checked.");
            } else {
                if (risk.value != null) valueInLimit = round(risk.value * rate);
                if (risk.maxLoss != null) lossInLimit = round(risk.maxLoss * rate);
                if (valueInLimit != null && valueInLimit > settings.orderValueLimit()) {
                    refusals.add("The order's value, " + money(valueInLimit, settings.limitCurrency()) + ", is above the Order Value Limit of "
                            + money(settings.orderValueLimit(), settings.limitCurrency()) + ".");
                }
                if (lossInLimit != null && lossInLimit > settings.orderValueLimit()) {
                    refusals.add("The Max Loss, " + money(lossInLimit, settings.limitCurrency()) + ", is above the Order Value Limit of "
                            + money(settings.orderValueLimit(), settings.limitCurrency()) + ".");
                }
            }
        }
        return new Assessment(risk.kind, describe(ticket, contracts), currency,
                risk.value == null ? null : round(risk.value), risk.maxLoss == null ? null : round(risk.maxLoss),
                settings.orderValueLimit(), settings.limitCurrency(), valueInLimit, lossInLimit, List.copyOf(refusals));
    }

    // --- Defined Risk ---

    /** An order's value and Max Loss in its own currency, or why it isn't Defined Risk. */
    private record Risk(String kind, Double value, Double maxLoss, List<String> refusals) {

        static Risk refused(String reason) {
            return new Risk(null, null, null, List.of(reason));
        }

        static Risk ok(String kind, double value, double maxLoss) {
            return new Risk(kind, value, maxLoss, List.of());
        }
    }

    private static Risk single(OrderTicket t, ContractInfo c, Double limit, PortfolioSnapshot account, List<WorkingOrder> working) {
        if (c.isStock()) return stock(t, c, limit, account, working);
        if (c.isOption()) return option(t, c, limit, account, working);
        return Risk.refused("Only Stocks, ETFs, Options and Option Combos can be ordered (this is a " + c.secType() + ").");
    }

    private static Risk stock(OrderTicket t, ContractInfo c, Double limit, PortfolioSnapshot account, List<WorkingOrder> working) {
        double value = limit == null ? 0 : limit * t.quantity();
        if (t.buys()) return Risk.ok("stock buy", value, value);
        double held = held(account, c.conId());
        double selling = working.stream().filter(w -> w.sells() && w.conId() == c.conId()).mapToDouble(WorkingOrder::remaining).sum();
        double free = held - selling;
        if (t.quantity() > free) {
            return new Risk("stock sell", value, 0.0, List.of("A sell may only reduce a Position, never open a short: the Account holds "
                    + num(held) + " " + c.label() + (selling > 0 ? ", of which " + num(selling) + " are already in working sell orders" : "")
                    + ", and this order sells " + t.quantity() + "."));
        }
        return Risk.ok("stock sell", value, 0);
    }

    private static Risk option(OrderTicket t, ContractInfo c, Double limit, PortfolioSnapshot account, List<WorkingOrder> working) {
        double premium = limit == null ? 0 : limit * c.multiplier() * t.quantity();
        if (t.buys()) return Risk.ok("long option", premium, premium);
        double contracts = t.quantity();
        if (c.isCall()) {
            // Covered: shares of the Underlying held, less what short calls and working sells already use.
            double shares = held(account, c.underConId());
            double used = shortCalls(account, c) * c.multiplier()
                    + working.stream().filter(w -> w.sells() && "STK".equals(w.secType()) && w.conId() == c.underConId()).mapToDouble(WorkingOrder::remaining).sum()
                    + working.stream().filter(w -> w.sells() && "OPT".equals(w.secType()) && "C".equals(w.right()) && sameUnderlying(w.symbol(), w.currency(), c))
                            .mapToDouble(w -> w.remaining() * w.multiplier()).sum();
            double needed = contracts * c.multiplier();
            if (shares - used < needed) {
                return new Risk("covered call", null, null, List.of("Naked short options are refused: selling " + t.quantity() + " " + c.label()
                        + " needs " + num(needed) + " shares of " + c.symbol() + " to cover it; the Account holds " + num(shares)
                        + (used > 0 ? ", of which " + num(used) + " already cover other calls or working sells" : "") + "."));
            }
            // The shares already held carry the risk; the call itself adds none.
            return Risk.ok("covered call", 0, 0);
        }
        // Cash-secured: the Account's cash covers buying the shares at the strike, for this
        // put and every short put already held or working.
        double needed = c.strike() * c.multiplier() * contracts;
        double maxLoss = Math.max(0, needed - premium);
        Double cash = account.totals() == null ? null : account.totals().cash();
        Double rate = rate(account, c.currency(), account.baseCurrency());
        if (cash == null || rate == null) {
            return new Risk("cash-secured put", maxLoss, maxLoss, List.of("Naked short options are refused: the Account's cash isn't known yet, so this put can't be checked as cash-secured."));
        }
        double committed = 0;
        for (var p : account.positions()) {
            if (p.option() != null && "P".equals(p.option().right()) && p.quantity() < 0) {
                Double r = rate(account, p.currency(), account.baseCurrency());
                committed += -p.quantity() * p.option().strike() * p.multiplier() * (r == null ? 1 : r);
            }
        }
        for (var w : working) {
            if (w.sells() && "OPT".equals(w.secType()) && "P".equals(w.right())) {
                Double r = rate(account, w.currency(), account.baseCurrency());
                committed += w.remaining() * w.strike() * w.multiplier() * (r == null ? 1 : r);
            }
        }
        double neededBase = needed * rate;
        if (cash - committed < neededBase) {
            return new Risk("cash-secured put", maxLoss, maxLoss, List.of("Naked short options are refused: selling " + t.quantity() + " " + c.label()
                    + " needs " + money(neededBase, account.baseCurrency()) + " in cash to secure it; the Account has " + money(cash, account.baseCurrency())
                    + (committed > 0 ? ", of which " + money(committed, account.baseCurrency()) + " already secures other short puts" : "") + "."));
        }
        return Risk.ok("cash-secured put", maxLoss, maxLoss);
    }

    private static Risk combo(OrderTicket t, List<ContractInfo> contracts, Double limit) {
        var legs = t.legs();
        if (legs.size() < 2 || legs.size() > MAX_LEGS) return Risk.refused("A Combo has 2 to " + MAX_LEGS + " Legs.");
        if (contracts.size() != legs.size()) return Risk.refused("IBKR knows no contract for one of the Legs.");
        var first = contracts.get(0);
        for (var c : contracts) {
            if (!c.isOption()) return Risk.refused("A Combo's Legs must all be Options (" + c.label() + " is a " + c.secType() + ").");
            if (c.underConId() != first.underConId() || !c.currency().equals(first.currency())) return Risk.refused("A Combo's Legs must all be on one Underlying.");
            if (!c.expiry().equals(first.expiry())) {
                return Risk.refused("A Combo's Legs must share one expiry: across expiries the Max Loss depends on the later Option's price, which the app can't bound.");
            }
            if (c.multiplier() != first.multiplier()) return Risk.refused("A Combo's Legs must share one multiplier.");
        }
        if (contracts.stream().map(ContractInfo::conId).distinct().count() != contracts.size()) return Risk.refused("A Combo can't use one contract twice.");

        int side = t.buys() ? 1 : -1;
        var options = new ArrayList<MaxLoss.OptionLeg>();
        for (int i = 0; i < legs.size(); i++) {
            var leg = legs.get(i);
            if (!ACTIONS.contains(leg.action())) return Risk.refused("Each Leg's action must be BUY or SELL.");
            var c = contracts.get(i);
            int legSide = "BUY".equals(leg.action()) ? 1 : -1;
            options.add(new MaxLoss.OptionLeg(c.isCall(), c.strike(), (double) side * legSide * leg.ratio() * t.quantity(), c.multiplier()));
        }
        var refusals = new ArrayList<String>();
        if (MaxLoss.netCalls(options) < 0) refusals.add("Naked short options are refused: this Combo sells more calls than it buys, so its loss has no bound.");
        if (MaxLoss.netPuts(options) < 0) refusals.add("Naked short options are refused: this Combo sells more puts than it buys.");
        if (!refusals.isEmpty() || limit == null) return new Risk("combo", null, null, refusals);
        double premiumPaid = side * limit * first.multiplier() * t.quantity();
        Double maxLoss = MaxLoss.of(options, premiumPaid);
        if (maxLoss == null) return Risk.refused("This Combo's loss has no bound.");
        return Risk.ok("combo", maxLoss, maxLoss);
    }

    // --- The Account ---

    private static double held(PortfolioSnapshot account, int conId) {
        return account.positions().stream().filter(p -> p.conid() == conId).mapToDouble(PortfolioSnapshot.Position::quantity).sum();
    }

    /** Short calls already held on this Option's Underlying, as a positive number of contracts. */
    private static double shortCalls(PortfolioSnapshot account, ContractInfo c) {
        return account.positions().stream()
                .filter(p -> p.option() != null && "C".equals(p.option().right()) && p.quantity() < 0 && sameUnderlying(p.option().underlying(), p.currency(), c))
                .mapToDouble(p -> -p.quantity())
                .sum();
    }

    private static boolean sameUnderlying(String symbol, String currency, ContractInfo c) {
        return c.symbol().equals(symbol) && c.currency().equals(currency);
    }

    /** How many units of `to` one unit of `from` is worth, from IBKR's rates (Base Currency per unit). */
    static Double rate(PortfolioSnapshot account, String from, String to) {
        if (from == null || to == null) return null;
        if (from.equals(to)) return 1.0;
        var rates = account.exchangeRates();
        Double fromBase = from.equals(account.baseCurrency()) ? Double.valueOf(1.0) : rates == null ? null : rates.get(from);
        Double toBase = to.equals(account.baseCurrency()) ? Double.valueOf(1.0) : rates == null ? null : rates.get(to);
        if (fromBase == null || toBase == null || toBase == 0) return null;
        return fromBase / toBase;
    }

    // --- Text ---

    static String describe(OrderTicket t, List<ContractInfo> contracts) {
        String price = t.limitPrice() == null ? "no limit" : "limit " + num(t.limitPrice());
        if (!t.isCombo()) {
            String what = contracts.isEmpty() ? "contract " + t.conId() : contracts.get(0).label();
            return t.action() + " " + t.quantity() + " " + what + " " + price;
        }
        var parts = new ArrayList<String>();
        for (int i = 0; i < t.legs().size(); i++) {
            var leg = t.legs().get(i);
            String what = i < contracts.size() ? contracts.get(i).label() : "contract " + leg.conId();
            parts.add(leg.action() + " " + leg.ratio() + " " + what);
        }
        return t.action() + " " + t.quantity() + " × [" + String.join(", ", parts) + "] " + price;
    }

    private static double round(double v) {
        return Math.round(v * 100) / 100.0;
    }

    private static String num(double v) {
        return v == Math.rint(v) ? String.valueOf((long) v) : String.format(Locale.ROOT, "%.4f", v).replaceAll("0+$", "");
    }

    private static String money(double v, String currency) {
        return String.format(Locale.ROOT, "%,.2f %s", v, currency);
    }
}
