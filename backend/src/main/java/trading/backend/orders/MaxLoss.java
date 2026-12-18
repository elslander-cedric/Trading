package trading.backend.orders;

import java.util.List;
import java.util.TreeSet;

/**
 * Max Loss of Options on one Underlying with one expiry, from their payoff at expiry. The
 * payoff is a straight line between strikes, so its lowest point is at a price of 0, at a
 * strike, or, when it slopes down above the highest strike, without bound.
 */
final class MaxLoss {

    /**
     * One Option in the resulting position.
     *
     * @param contracts signed: positive is long, negative short
     */
    record OptionLeg(boolean call, double strike, double contracts, double multiplier) {

        double payoffAt(double price) {
            double intrinsic = call ? Math.max(price - strike, 0) : Math.max(strike - price, 0);
            return contracts * multiplier * intrinsic;
        }
    }

    private MaxLoss() {}

    /** The payoff at expiry of all legs at one Underlying price, before premium. */
    static double payoffAt(List<OptionLeg> legs, double price) {
        return legs.stream().mapToDouble(l -> l.payoffAt(price)).sum();
    }

    /** Net calls held: when below 0, the payoff falls without bound as the price rises. */
    static double netCalls(List<OptionLeg> legs) {
        return legs.stream().filter(OptionLeg::call).mapToDouble(OptionLeg::contracts).sum();
    }

    /** Net puts held: when below 0, some put is short with no long put to cover it. */
    static double netPuts(List<OptionLeg> legs) {
        return legs.stream().filter(l -> !l.call()).mapToDouble(OptionLeg::contracts).sum();
    }

    /**
     * The most the position can lose at expiry, after paying `premiumPaid` (negative for a
     * credit received). Null when the loss has no bound. Never below 0.
     */
    static Double of(List<OptionLeg> legs, double premiumPaid) {
        if (netCalls(legs) < 0) return null;
        var prices = new TreeSet<Double>();
        prices.add(0.0);
        for (var l : legs) prices.add(l.strike());
        double worst = prices.stream().mapToDouble(p -> payoffAt(legs, p) - premiumPaid).min().orElse(-premiumPaid);
        return Math.max(0, -worst);
    }
}
