package trading.backend.orders;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static trading.backend.orders.Fixtures.*;

import java.util.List;
import org.junit.jupiter.api.Test;

class OrderGuardsTest {

    private static OrderGuards.Assessment assess(OrderTicket t, List<ContractInfo> cs, trading.backend.ib.PortfolioSnapshot account, List<WorkingOrder> working) {
        return OrderGuards.assess(t, cs, account, working, LIMIT_5000_EUR);
    }

    private static boolean refusedWith(OrderGuards.Assessment a, String text) {
        return a.refusals().stream().anyMatch(r -> r.contains(text));
    }

    // --- Live-account lock ---

    @Test
    void ordersGoOnlyToAPaperAccountUnlessTheLiveAccountIsAllowed() {
        assertTrue(OrderGuards.isPaperAccount("DUR401751"));
        assertFalse(OrderGuards.isPaperAccount("U1234567"));
        assertNull(OrderGuards.accountRefusal("DUR401751", LIMIT_5000_EUR));
        assertTrue(OrderGuards.accountRefusal("U1234567", LIMIT_5000_EUR).contains("locked to the Paper Account"));
        assertNull(OrderGuards.accountRefusal("U1234567", new OrderSettings(5000.0, "EUR", true, null)));
        assertTrue(OrderGuards.accountRefusal(null, LIMIT_5000_EUR).contains("not named"));
    }

    // --- Limit orders only ---

    @Test
    void refusesMarketOrdersAndOrdersWithoutALimitPrice() {
        var market = new OrderTicket("BUY", 1, "MKT", null, "DAY", AAPL, null, null);
        var a = assess(market, List.of(stockInfo(AAPL, "AAPL")), account(List.of()), List.of());
        assertTrue(refusedWith(a, "a MKT order is refused"), a.refusals().toString());
        assertTrue(refusedWith(a, "no limit price"));
        var noType = new OrderTicket("BUY", 1, null, 100.0, "DAY", AAPL, null, null);
        assertTrue(refusedWith(assess(noType, List.of(stockInfo(AAPL, "AAPL")), account(List.of()), List.of()), "without a type"));
        var stop = new OrderTicket("BUY", 1, "STP LMT", 100.0, "DAY", AAPL, null, null);
        assertFalse(assess(stop, List.of(stockInfo(AAPL, "AAPL")), account(List.of()), List.of()).passed());
    }

    // --- Order Value Limit ---

    @Test
    void refusesEveryOrderWhenNoLimitIsSet() {
        var a = OrderGuards.assess(limit("BUY", 1, 10, AAPL), List.of(stockInfo(AAPL, "AAPL")), account(List.of()), List.of(),
                OrderSettings.none("No Order Value Limit: orders.properties does not exist."));
        assertEquals(List.of("No Order Value Limit: orders.properties does not exist."), a.refusals());
    }

    @Test
    void comparesTheValueInTheLimitsCurrency() {
        // 50 × 100 USD = 5,000 USD = 4,500 EUR at 0.9: within 5,000 EUR.
        var ok = assess(limit("BUY", 50, 100, AAPL), List.of(stockInfo(AAPL, "AAPL")), account(List.of()), List.of());
        assertTrue(ok.passed(), ok.refusals().toString());
        assertEquals(5000.0, ok.orderValue());
        assertEquals(4500.0, ok.orderValueInLimit());
        assertEquals("stock buy", ok.kind());
        // 60 × 100 USD = 5,400 EUR: above.
        var over = assess(limit("BUY", 60, 100, AAPL), List.of(stockInfo(AAPL, "AAPL")), account(List.of()), List.of());
        assertTrue(refusedWith(over, "above the Order Value Limit of 5,000.00 EUR"), over.refusals().toString());
    }

    @Test
    void refusesWhenTheExchangeRateIsUnknown() {
        var jpy = new ContractInfo(7, "STK", "SONY", "SONY", "JPY", "SMART", 1, null, 0, null, 0, null);
        assertTrue(refusedWith(assess(limit("BUY", 1, 10, 7), List.of(jpy), account(List.of()), List.of()), "No exchange rate from JPY to EUR"));
    }

    @Test
    void anOrderInACurrencyWithItsOwnLimitNeedsNoRate() {
        var jpy = new ContractInfo(7, "STK", "SONY", "SONY", "JPY", "SMART", 1, null, 0, null, 0, null);
        var settings = new OrderSettings(5000.0, "EUR", false, null, java.util.Map.of("EUR", 5000.0, "JPY", 800_000.0));
        var ok = OrderGuards.assess(limit("BUY", 100, 3000, 7), List.of(jpy), account(List.of()), List.of(), settings);
        assertTrue(ok.passed(), ok.refusals().toString());
        assertEquals("JPY", ok.limitCurrency());
        assertEquals(300_000.0, ok.orderValueInLimit());
        var over = OrderGuards.assess(limit("BUY", 300, 3000, 7), List.of(jpy), account(List.of()), List.of(), settings);
        assertTrue(refusedWith(over, "above the Order Value Limit of 800,000.00 JPY"));
    }

    // --- Stocks and ETFs ---

    @Test
    void aStockSellMayOnlyReduceAPosition() {
        var info = List.of(stockInfo(AAPL, "AAPL"));
        var held = account(List.of(stock(AAPL, "AAPL", 10)));
        var ok = assess(limit("SELL", 10, 100, AAPL), info, held, List.of());
        assertTrue(ok.passed(), ok.refusals().toString());
        assertEquals(0.0, ok.maxLoss());
        assertTrue(refusedWith(assess(limit("SELL", 11, 100, AAPL), info, held, List.of()), "never open a short"));
        assertTrue(refusedWith(assess(limit("SELL", 1, 100, AAPL), info, account(List.of()), List.of()), "never open a short"));
    }

    @Test
    void workingSellsCountAgainstThePosition() {
        var info = List.of(stockInfo(AAPL, "AAPL"));
        var held = account(List.of(stock(AAPL, "AAPL", 10)));
        var a = assess(limit("SELL", 5, 100, AAPL), info, held, List.of(workingSell(AAPL, "STK", null, 6)));
        assertTrue(refusedWith(a, "6 are already in working sell orders"), a.refusals().toString());
    }

    // --- Single Options ---

    @Test
    void aBoughtOptionCanLoseItsPremium() {
        var a = assess(limit("BUY", 2, 3.5, 11), List.of(option(11, "C", 200)), account(List.of()), List.of());
        assertTrue(a.passed(), a.refusals().toString());
        assertEquals("long option", a.kind());
        assertEquals(700.0, a.maxLoss());
        assertEquals(700.0, a.orderValue());
    }

    @Test
    void aNakedShortCallIsRefusedAndACoveredOnePasses() {
        var call = List.of(option(11, "C", 200));
        assertTrue(refusedWith(assess(limit("SELL", 1, 2, 11), call, account(List.of()), List.of()), "Naked short call"));
        assertTrue(refusedWith(assess(limit("SELL", 1, 2, 11), call, account(List.of(stock(AAPL, "AAPL", 99))), List.of()), "needs 100 shares"));
        var roomy = new OrderSettings(20_000.0, "EUR", false, null);
        var covered = OrderGuards.assess(limit("SELL", 1, 2, 11), call, account(List.of(stock(AAPL, "AAPL", 100))), List.of(), roomy);
        assertTrue(covered.passed(), covered.refusals().toString());
        assertEquals("covered call", covered.kind());
        // ADR 0006: the covering shares count at today's price (100): 100 × 100 less the 200 premium.
        assertEquals(9800.0, covered.maxLoss());
        // Within 5,000 EUR that is too much: the shares' own risk counts.
        assertTrue(refusedWith(assess(limit("SELL", 1, 2, 11), call, account(List.of(stock(AAPL, "AAPL", 100))), List.of()), "The Max Loss"));
    }

    @Test
    void sharesAlreadyCoveringCallsDoNotCoverAgain() {
        var call = List.of(option(11, "C", 200));
        var account = account(List.of(stock(AAPL, "AAPL", 100), shortCall(12, "AAPL", 210, 1)));
        assertTrue(refusedWith(assess(limit("SELL", 1, 2, 11), call, account, List.of()), "already cover"));
        var working = List.of(workingSell(13, "OPT", "C", 1));
        assertTrue(refusedWith(assess(limit("SELL", 1, 2, 11), call, account(List.of(stock(AAPL, "AAPL", 100))), working), "already cover"));
    }

    @Test
    void aShortPutMustBeSecuredByCashInItsCurrency() {
        var put = List.of(option(21, "P", 40));
        // Needs 40 × 100 = 4,000 USD in cash; the 100,000 EUR don't count.
        assertTrue(refusedWith(assess(limit("SELL", 1, 1, 21), put, account(3_000, List.of()), List.of()), "Naked short put: securing it needs 4,000.00 USD"));
        var ok = assess(limit("SELL", 1, 1, 21), put, account(4_000, List.of()), List.of());
        assertTrue(ok.passed(), ok.refusals().toString());
        assertEquals("cash-secured put", ok.kind());
        assertEquals(3900.0, ok.maxLoss());
        // A short put already held uses part of the cash.
        assertTrue(refusedWith(assess(limit("SELL", 1, 1, 21), put, account(5_000, List.of(shortPut(22, "AAPL", 30, 1))), List.of()), "already secures"));
    }

    // --- Combos ---

    @Test
    void aDebitVerticalCanLoseWhatItCosts() {
        var cs = List.of(option(31, "C", 100), option(32, "C", 110));
        var a = assess(combo("BUY", 2, 4.0, leg(31, "BUY"), leg(32, "SELL")), cs, account(List.of()), List.of());
        assertTrue(a.passed(), a.refusals().toString());
        assertEquals("combo", a.kind());
        assertEquals(800.0, a.maxLoss());
    }

    @Test
    void aCreditVerticalCanLoseItsWidthLessTheCredit() {
        var cs = List.of(option(41, "P", 100), option(42, "P", 95));
        // Sell the 100 put, buy the 95 put, for a credit of 1.50: as a BUY at -1.50 or a SELL at 1.50.
        var asBuy = assess(combo("BUY", 1, -1.5, leg(41, "SELL"), leg(42, "BUY")), cs, account(List.of()), List.of());
        assertEquals(350.0, asBuy.maxLoss());
        var asSell = assess(combo("SELL", 1, 1.5, leg(41, "BUY"), leg(42, "SELL")), cs, account(List.of()), List.of());
        assertEquals(350.0, asSell.maxLoss());
        assertTrue(asSell.passed(), asSell.refusals().toString());
    }

    @Test
    void anIronCondorLosesItsWiderWingLessTheCredit() {
        var cs = List.of(option(51, "P", 90), option(52, "P", 95), option(53, "C", 105), option(54, "C", 115));
        var a = assess(combo("BUY", 1, -2.0, leg(51, "BUY"), leg(52, "SELL"), leg(53, "SELL"), leg(54, "BUY")), cs, account(List.of()), List.of());
        assertTrue(a.passed(), a.refusals().toString());
        assertEquals(800.0, a.maxLoss());
    }

    @Test
    void aButterflyCanLoseItsDebit() {
        var cs = List.of(option(61, "C", 95), option(62, "C", 100), option(63, "C", 105));
        var t = new OrderTicket("BUY", 1, "LMT", 1.2, "DAY", null,
                List.of(new OrderTicket.Leg(61, "BUY", 1), new OrderTicket.Leg(62, "SELL", 2), new OrderTicket.Leg(63, "BUY", 1)), null);
        var a = assess(t, cs, account(List.of()), List.of());
        assertTrue(a.passed(), a.refusals().toString());
        assertEquals(120.0, a.maxLoss());
    }

    @Test
    void leftOverShortCallsInAComboNeedSharesCountedAtTodaysPrice() {
        var calls = List.of(option(71, "C", 100), option(72, "C", 110));
        var ratio = new OrderTicket("BUY", 1, "LMT", 0.5, "DAY", null, List.of(new OrderTicket.Leg(71, "BUY", 1), new OrderTicket.Leg(72, "SELL", 2)), null);
        assertTrue(refusedWith(assess(ratio, calls, account(List.of()), List.of()), "Naked short call: covering it needs 100 shares of AAPL"));
        var covered = OrderGuards.assess(ratio, calls, account(List.of(stock(AAPL, "AAPL", 100))), List.of(), new OrderSettings(20_000.0, "EUR", false, null));
        assertTrue(covered.passed(), covered.refusals().toString());
        // Worst at 0: the shares lose 100 × 100 and the debit of 50 is gone.
        assertEquals(10_050.0, covered.maxLoss());
        // Selling a debit spread as a whole turns it into a credit spread: still covered by its own Legs.
        assertTrue(assess(combo("SELL", 1, 4.0, leg(71, "BUY"), leg(72, "SELL")), calls, account(List.of()), List.of()).passed());
    }

    @Test
    void leftOverShortPutsInAComboNeedCashAtTheHighestSoldStrike() {
        var puts = List.of(option(73, "P", 100), option(74, "P", 90));
        var putRatio = new OrderTicket("BUY", 1, "LMT", 0.5, "DAY", null, List.of(new OrderTicket.Leg(73, "BUY", 1), new OrderTicket.Leg(74, "SELL", 2)), null);
        assertTrue(refusedWith(assess(putRatio, puts, account(8_999, List.of()), List.of()), "Naked short put: securing it needs 9,000.00 USD"));
        var secured = OrderGuards.assess(putRatio, puts, account(9_000, List.of()), List.of(), new OrderSettings(20_000.0, "EUR", false, null));
        assertTrue(secured.passed(), secured.refusals().toString());
        // Worst at 0: +100 −180 per share, less the 0.50 debit: 8,050.
        assertEquals(8_050.0, secured.maxLoss());
    }

    @Test
    void refusesCombosAcrossTradingClasses() {
        var mixed = List.of(option(75, "C", 100), new ContractInfo(76, "OPT", "AAPL", "AAPL7", "USD", "SMART", 100, "C", 110, "20270115", AAPL, "AAPL7"));
        assertTrue(refusedWith(assess(combo("BUY", 1, 1, leg(75, "BUY"), leg(76, "SELL")), mixed, account(List.of()), List.of()), "one trading class"));
    }

    @Test
    void refusesCombosAcrossExpiriesUnderlyingsOrTypes() {
        var calendar = List.of(option(81, "C", 100, "20270115"), option(82, "C", 100, "20270219"));
        assertTrue(refusedWith(assess(combo("BUY", 1, 1, leg(81, "SELL"), leg(82, "BUY")), calendar, account(List.of()), List.of()), "one expiry"));
        var withStock = List.of(option(83, "C", 100), stockInfo(AAPL, "AAPL"));
        assertTrue(refusedWith(assess(combo("BUY", 1, 1, leg(83, "SELL"), leg(AAPL, "BUY")), withStock, account(List.of()), List.of()), "must all be Options"));
    }

    @Test
    void theMaxLossOfAComboMustBeWithinTheLimit() {
        var cs = List.of(option(91, "C", 100), option(92, "C", 200));
        // 100 wide, 10 units: a debit of 60 × 100 × 10 = 60,000 USD.
        var a = assess(combo("BUY", 10, 60, leg(91, "BUY"), leg(92, "SELL")), cs, account(List.of()), List.of());
        assertTrue(refusedWith(a, "The Max Loss, 54,000.00 EUR, is above the Order Value Limit"), a.refusals().toString());
    }

    @Test
    void refusesOtherInstrumentTypes() {
        var cfd = new ContractInfo(9, "CFD", "AAPL", "AAPL", "USD", "SMART", 1, null, 0, null, 0, null);
        assertTrue(refusedWith(assess(limit("BUY", 1, 10, 9), List.of(cfd), account(List.of()), List.of()), "this is a CFD"));
    }
}
