package trading.backend.orders;

import com.fasterxml.jackson.annotation.JsonIgnore;
import java.util.List;

/**
 * An order as the user asked for it, before any guard has looked at it. Either `conId`
 * (one Stock, ETF or Option) or `legs` (a Combo) is set, never both. `orderType` and
 * `limitPrice` are kept as sent, so a market order or a missing limit reaches the guards
 * and is refused there, in the Order Journal, rather than lost as a bad request.
 *
 * @param action      BUY or SELL; for a Combo it applies to the Combo as a whole
 * @param quantity    shares or contracts; for a Combo, the number of Combo units
 * @param limitPrice  per share or contract; for a Combo, per unit: positive is a debit,
 *                    negative a credit (IBKR's convention)
 * @param timeInForce DAY or GTC
 * @param tradeIdeaId the Trade Idea this order comes from, if any
 */
public record OrderTicket(
        String action,
        int quantity,
        String orderType,
        Double limitPrice,
        String timeInForce,
        Integer conId,
        List<Leg> legs,
        String tradeIdeaId) {

    /** One Leg of a Combo: a contract, its side and its ratio. */
    public record Leg(int conId, String action, int ratio) {}

    @JsonIgnore
    public boolean isCombo() {
        return legs != null && !legs.isEmpty();
    }

    /** The contract ids to look up: the one contract, or each Leg's. */
    @JsonIgnore
    public List<Integer> conIds() {
        return isCombo() ? legs.stream().map(Leg::conId).toList() : List.of(conId);
    }

    @JsonIgnore
    public boolean buys() {
        return "BUY".equals(action);
    }
}
