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
 *       may only reduce a Position, never open a short. Options follow ADR 0006, a single
 *       Option being a Combo of one Leg: all Legs on one Underlying, expiry and trading class;
 *       bought calls cover sold calls and bought puts sold puts; sold calls left over need held
 *       shares (Covered Call), sold puts left over need cash in the Option's currency at the
 *       highest sold put strike (Cash-secured Put). Max Loss is the outcome at expiry, covering
 *       shares counted at today's price.</li>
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
                        ? combo(ticket, contracts, limit, account, working)
                        : single(ticket, contracts.get(0), limit, account, working);
        refusals.addAll(risk.refusals);

        String currency = contracts.isEmpty() ? null : contracts.get(0).currency();
        var applied = currency == null ? null : settings.limitFor(currency);
        Double limitValue = applied == null ? settings.orderValueLimit() : applied.getValue();
        String limitCurrency = applied == null ? settings.limitCurrency() : applied.getKey();
        Double valueInLimit = null, lossInLimit = null;
        if (applied != null && (risk.value != null || risk.maxLoss != null)) {
            Double rate = rate(account, currency, limitCurrency);
            if (rate == null) {
                refusals.add("No exchange rate from " + currency + " to " + limitCurrency + ", so the Order Value Limit can't be checked. Set orderValueLimit."
                        + currency + " in " + OrderSettings.FILE_NAME + " to give " + currency + " orders their own limit.");
            } else {
                if (risk.value != null) valueInLimit = round(risk.value * rate);
                if (risk.maxLoss != null) lossInLimit = round(risk.maxLoss * rate);
                if (valueInLimit != null && valueInLimit > limitValue) {
                    refusals.add("The order's value, " + money(valueInLimit, limitCurrency) + ", is above the Order Value Limit of " + money(limitValue, limitCurrency) + ".");
                }
                if (lossInLimit != null && lossInLimit > limitValue) {
                    refusals.add("The Max Loss, " + money(lossInLimit, limitCurrency) + ", is above the Order Value Limit of " + money(limitValue, limitCurrency) + ".");
                }
            }
        }
        return new Assessment(risk.kind, describe(ticket, contracts), currency,
                risk.value == null ? null : round(risk.value), risk.maxLoss == null ? null : round(risk.maxLoss),
                limitValue, limitCurrency, valueInLimit, lossInLimit, List.copyOf(refusals));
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

    /** A single Option is a Combo of one Leg: the same rule applies (ADR 0006). */
    private static Risk option(OrderTicket t, ContractInfo c, Double limit, PortfolioSnapshot account, List<WorkingOrder> working) {
        var one = new OrderTicket(t.action(), t.quantity(), t.orderType(), t.limitPrice(), t.timeInForce(), null,
                List.of(new OrderTicket.Leg(c.conId(), "BUY", 1)), t.tradeIdeaId());
        return options(one, List.of(c), limit, account, working, false);
    }

    private static Risk combo(OrderTicket t, List<ContractInfo> contracts, Double limit, PortfolioSnapshot account, List<WorkingOrder> working) {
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
            if (!java.util.Objects.equals(c.tradingClass(), first.tradingClass())) return Risk.refused("A Combo's Legs must share one trading class.");
            if (c.multiplier() != first.multiplier()) return Risk.refused("A Combo's Legs must share one multiplier.");
        }
        if (contracts.stream().map(ContractInfo::conId).distinct().count() != contracts.size()) {
            return Risk.refused("The same Option is in two Legs; change its ratio instead.");
        }
        for (var leg : legs) if (!ACTIONS.contains(leg.action())) return Risk.refused("Each Leg's action must be BUY or SELL.");
        return options(t, contracts, limit, account, working, true);
    }

    /**
     * Options on one Underlying with one expiry (ADR 0006). Bought calls cover sold calls one
     * for one, and bought puts sold puts. Sold calls left over need held shares of the
     * Underlying; sold puts left over need cash in the contract's currency at the highest sold
     * put strike. Max Loss is the outcome at expiry, with covering shares counted at today's price.
     */
    private static Risk options(OrderTicket t, List<ContractInfo> contracts, Double limit, PortfolioSnapshot account, List<WorkingOrder> working, boolean isCombo) {
        var first = contracts.get(0);
        double m = first.multiplier();
        int side = t.buys() ? 1 : -1;
        var legs = new ArrayList<MaxLoss.OptionLeg>();
        double highestSoldPut = 0;
        for (int i = 0; i < t.legs().size(); i++) {
            var leg = t.legs().get(i);
            var c = contracts.get(i);
            double signed = (double) side * ("BUY".equals(leg.action()) ? 1 : -1) * leg.ratio() * t.quantity();
            legs.add(new MaxLoss.OptionLeg(c.isCall(), c.strike(), signed, m));
            if (!c.isCall() && signed < 0) highestSoldPut = Math.max(highestSoldPut, c.strike());
        }
        double uncoveredCalls = Math.max(0, -MaxLoss.netCalls(legs));
        double uncoveredPuts = Math.max(0, -MaxLoss.netPuts(legs));
        String kind = !isCombo && uncoveredCalls == 0 && uncoveredPuts == 0 ? "long option"
                : !isCombo && uncoveredCalls > 0 ? "covered call"
                : !isCombo ? "cash-secured put"
                : "combo";
        var refusals = new ArrayList<String>();

        double coveringShares = 0;
        Double sharePrice = null;
        if (uncoveredCalls > 0) {
            double needed = uncoveredCalls * m;
            double shares = held(account, first.underConId());
            double used = shortCalls(account, first) * m
                    + working.stream().filter(w -> w.sells() && "STK".equals(w.secType()) && w.conId() == first.underConId()).mapToDouble(WorkingOrder::remaining).sum()
                    + working.stream().filter(w -> w.sells() && "OPT".equals(w.secType()) && "C".equals(w.right()) && sameUnderlying(w.symbol(), w.currency(), first))
                            .mapToDouble(w -> w.remaining() * w.multiplier()).sum();
            if (shares - used < needed) {
                refusals.add("Naked short call: covering it needs " + num(needed) + " shares of " + first.symbol() + "; the Account holds " + num(shares)
                        + (used > 0 ? ", of which " + num(used) + " already cover other calls or working sells" : "") + ".");
            } else {
                coveringShares = needed;
                sharePrice = price(account, first.underConId());
                if (sharePrice == null) refusals.add("Today's price of " + first.symbol() + " isn't known yet, so the Max Loss with the covering shares can't be worked out.");
            }
        }
        if (uncoveredPuts > 0) {
            String ccy = first.currency();
            double needed = uncoveredPuts * highestSoldPut * m;
            Double cash = cashIn(account, ccy);
            double committed = 0;
            for (var p : account.positions()) {
                if (p.option() != null && "P".equals(p.option().right()) && p.quantity() < 0 && ccy.equals(p.currency())) {
                    committed += -p.quantity() * p.option().strike() * p.multiplier();
                }
            }
            for (var w : working) {
                if (w.sells() && "OPT".equals(w.secType()) && "P".equals(w.right()) && ccy.equals(w.currency())) committed += w.remaining() * w.strike() * w.multiplier();
            }
            if (cash == null) {
                refusals.add("Naked short put: securing it needs " + money(needed, ccy) + " cash, and the Account's cash isn't known yet.");
            } else if (cash - committed < needed) {
                refusals.add("Naked short put: securing it needs " + money(needed, ccy) + " cash; the Account has " + money(cash, ccy)
                        + (committed > 0 ? ", of which " + money(committed, ccy) + " already secures other short puts" : "") + ".");
            }
        }
        if (!refusals.isEmpty() || limit == null) return new Risk(kind, null, null, refusals);
        double premiumPaid = side * limit * m * t.quantity();
        Double maxLoss = MaxLoss.of(legs, premiumPaid, coveringShares, sharePrice == null ? 0 : sharePrice);
        if (maxLoss == null) return new Risk(kind, null, null, List.of("This order's loss has no bound."));
        return Risk.ok(kind, maxLoss, maxLoss);
    }

    // --- The Account ---

    /** Today's price of a held contract, from the Account's Position. */
    private static Double price(PortfolioSnapshot account, int conId) {
        return account.positions().stream().filter(p -> p.conid() == conId && p.marketPrice() > 0).map(PortfolioSnapshot.Position::marketPrice).findFirst().orElse(null);
    }

    /** The Account's cash in one currency: 0 when it holds none, null when the Account sent no balances. */
    private static Double cashIn(PortfolioSnapshot account, String currency) {
        if (account.cash() == null) return null;
        return account.cash().stream().filter(c -> currency.equals(c.currency())).mapToDouble(PortfolioSnapshot.Cash::balance).sum();
    }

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
