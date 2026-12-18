package trading.backend.ib;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import com.ib.client.Contract;
import com.ib.client.ContractDetails;
import java.util.List;
import org.junit.jupiter.api.Test;
import trading.backend.ib.OptionMapping.ParameterRow;

class OptionMappingTest {

    @Test
    void keepsTheSmartRowsWithTheUnderlyingsOwnClassFirstAndSortsDatesAndStrikes() {
        var rows = List.of(
                new ParameterRow("CBOE", "SPY", "100", List.of("20261218"), List.of(600.0)),
                new ParameterRow("SMART", "2SPY", "100", List.of("20270115", "20261218", "20261231"), List.of(500.0)),
                new ParameterRow("SMART", "SPY", "100", List.of("20261231", "20261218"), List.of(690.0, 680.0, -1.0)));
        var p = OptionMapping.parameters(756733, "SPY", "USD", rows);
        assertEquals(List.of("CBOE", "SMART"), p.exchanges());
        assertEquals(2, p.classes().size());
        var spy = p.classes().get(0);
        assertEquals("SPY", spy.tradingClass());
        assertEquals(100, spy.multiplier());
        assertEquals(List.of("2026-12-18", "2026-12-31"), spy.expirations());
        assertEquals(List.of(680.0, 690.0), spy.strikes());
        assertEquals("2SPY", p.classes().get(1).tradingClass());
    }

    @Test
    void fallsBackToTheFirstExchangeWithoutASmartRow() {
        var rows = List.of(new ParameterRow("EUREX", "ASML", "100", List.of("20270115"), List.of(700.0)));
        var p = OptionMapping.parameters(117902840, "ASML", "EUR", rows);
        assertEquals("ASML", p.classes().get(0).tradingClass());
        assertEquals(0, OptionMapping.parameters(1, "X", "USD", List.of()).classes().size());
    }

    @Test
    void readsMultipliers() {
        assertEquals(100, OptionMapping.multiplier("100"));
        assertEquals(10, OptionMapping.multiplier("10"));
        assertEquals(100, OptionMapping.multiplier(""));
        assertEquals(100, OptionMapping.multiplier(null));
    }

    @Test
    void turnsContractDetailsIntoAnOptionContract() {
        var c = new Contract();
        c.conid(812345678);
        c.symbol("AAPL");
        c.secType("OPT");
        c.tradingClass("AAPL");
        c.lastTradeDateOrContractMonth("20270115");
        c.strike(250);
        c.right("C");
        c.multiplier("100");
        c.exchange("SMART");
        c.currency("USD");
        var d = new ContractDetails();
        d.contract(c);
        assertEquals(new OptionMapping.OptionContract(812345678, "AAPL", "AAPL", "2027-01-15", 250, "C", 100, "SMART", "USD"),
                OptionMapping.contractOf(d));
    }

    @Test
    void anOptionQuotePrefersModelGreeksAndDropsIbkrsNoValueMarkers() {
        var q = new OptionMapping.OptionQuoteBuilder();
        q.dataType(3);
        q.tick(66, 4.10); // delayed bid
        q.tick(67, 4.30); // delayed ask
        q.computation(80, 0.31, 0.52, 0.03, 0.20, -0.08, 684.0); // delayed bid computation
        q.computation(83, 0.30, 0.50, Double.MAX_VALUE, 0.21, -0.07, 684.5); // delayed model
        var quote = q.build(5);
        assertEquals(4.10, quote.bid());
        assertEquals(4.30, quote.ask());
        assertNull(quote.last());
        assertEquals(0.30, quote.impliedVol());
        assertEquals(0.50, quote.delta());
        // The model sent no gamma; the bid computation's is used.
        assertEquals(0.03, quote.gamma());
        assertEquals(684.5, quote.underlyingPrice());
        assertEquals("delayed", quote.dataType());
    }

    @Test
    void anOptionQuoteWithoutComputationsHasNoGreeks() {
        var q = new OptionMapping.OptionQuoteBuilder();
        q.computation(13, -1, -2, Double.MAX_VALUE, Double.MAX_VALUE, Double.MAX_VALUE, -1);
        var quote = q.build(5);
        assertNull(quote.impliedVol());
        assertNull(quote.delta());
        assertNull(quote.gamma());
        assertNull(quote.underlyingPrice());
        assertNull(quote.dataType());
    }

    @Test
    void tellsWhenAnOptionSnapshotHasItsQuoteAndItsModel() {
        var q = new OptionMapping.OptionQuoteBuilder();
        q.tick(66, 4.10);
        q.computation(80, 0.31, 0.52, 0.03, 0.20, -0.08, 684.0);
        assertEquals(false, q.hasQuote());
        assertEquals(false, q.hasModel());
        q.tick(67, 4.30);
        assertEquals(true, q.hasQuote());
        q.computation(83, 0.30, 0.50, 0.03, 0.21, -0.07, 684.5);
        assertEquals(true, q.hasModel());
    }
}
