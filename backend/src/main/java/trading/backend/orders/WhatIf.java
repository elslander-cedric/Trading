package trading.backend.orders;

/**
 * IBKR's What-if Check for one order: its margin and commission impact, from the OrderState
 * IBKR returns instead of placing the order. A null means IBKR left the value out.
 *
 * @param initMarginChange    change in initial margin, in `marginCurrency`
 * @param maintMarginChange   change in maintenance margin
 * @param equityWithLoanChange change in equity with loan value
 * @param initMarginAfter     initial margin once the order fills
 * @param maintMarginAfter    maintenance margin once the order fills
 * @param commission          IBKR's estimate, in `commissionCurrency`; min and max when it gives a range
 * @param warning             IBKR's warning text, if any
 */
public record WhatIf(
        String status,
        Double initMarginChange,
        Double maintMarginChange,
        Double equityWithLoanChange,
        Double initMarginAfter,
        Double maintMarginAfter,
        String marginCurrency,
        Double commission,
        Double minCommission,
        Double maxCommission,
        String commissionCurrency,
        String warning) {}
