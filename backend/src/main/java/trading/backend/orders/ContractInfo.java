package trading.backend.orders;

import com.fasterxml.jackson.annotation.JsonIgnore;

/**
 * What the guards need to know about one contract, from IBKR's contract details.
 *
 * @param secType    STK (Stocks and ETFs), OPT, or anything else, which is refused
 * @param symbol     the Stock's symbol, or an Option's Underlying symbol
 * @param multiplier 1 for Stocks, usually 100 for Options
 * @param right      C or P for Options, else null
 * @param expiry     YYYYMMDD for Options, else null
 * @param underConId an Option's Underlying contract id, else 0
 * @param tradingClass IBKR's trading class, e.g. SPY; a Combo's Legs share one
 */
public record ContractInfo(
        int conId,
        String secType,
        String symbol,
        String localSymbol,
        String currency,
        String exchange,
        double multiplier,
        String right,
        double strike,
        String expiry,
        int underConId,
        String tradingClass) {

    @JsonIgnore
    public boolean isStock() {
        return "STK".equals(secType);
    }

    @JsonIgnore
    public boolean isOption() {
        return "OPT".equals(secType);
    }

    @JsonIgnore
    public boolean isCall() {
        return "C".equals(right);
    }

    @JsonIgnore
    public String label() {
        return localSymbol == null || localSymbol.isBlank() ? symbol : localSymbol;
    }
}
