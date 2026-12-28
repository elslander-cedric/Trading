package trading.backend.ib;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.ib.client.Contract;
import com.ib.client.ContractDetails;
import java.util.List;
import org.junit.jupiter.api.Test;

class MarketMappingTest {

    @Test
    void aQuotePrefersRealTimeTicksAndIgnoresMissingPrices() {
        var q = new MarketMapping.QuoteBuilder();
        q.dataType(3);
        q.tick(68, 101.5); // delayed last
        q.tick(75, 100.0); // delayed close
        q.tick(66, -1); // delayed bid: none
        q.tick(4, 102.0); // real-time last
        assertEquals(new MarketMapping.Quote(7, 102.0, 100.0, null, null, "delayed"), q.build(7));
    }

    @Test
    void namesTheMarketDataTypes() {
        assertEquals("real-time", MarketMapping.dataTypeName(1));
        assertEquals("frozen", MarketMapping.dataTypeName(2));
        assertEquals("delayed", MarketMapping.dataTypeName(3));
        assertEquals("delayed-frozen", MarketMapping.dataTypeName(4));
        assertNull(MarketMapping.dataTypeName(9));
    }

    @Test
    void readsDailyBarDates() {
        assertEquals("2026-12-17", MarketMapping.barDate("20261217"));
        assertEquals("2026-12-17", MarketMapping.barDate("20261217 00:00:00 US/Eastern"));
        assertThrows(IllegalArgumentException.class, () -> MarketMapping.barDate("Dec 17 2026"));
    }

    @Test
    void tellsNoticesFromFailures() {
        assertTrue(MarketMapping.isNotice(10167));
        assertTrue(MarketMapping.isNotice(2176));
        assertTrue(MarketMapping.isNotice(492));
        assertFalse(MarketMapping.isNotice(162));
        assertFalse(MarketMapping.isNotice(200));
    }

    @Test
    void turnsContractDetailsIntoAnInstrumentWithItsListingExchange() {
        var c = new Contract();
        c.conid(117902840);
        c.symbol("ASML");
        c.secType("STK");
        c.exchange("SMART");
        c.primaryExch("AEB");
        c.currency("EUR");
        var d = new ContractDetails();
        d.contract(c);
        d.longName("ASML HOLDING NV");
        d.stockType("COMMON");
        d.industry("Technology");
        d.category("Semiconductors");
        d.secIdList(List.of(new com.ib.client.TagValue("ISIN", "NL0010273215")));
        assertEquals(new MarketMapping.Instrument(117902840, "ASML", "ASML HOLDING NV", "STK", "AEB", "EUR", "COMMON", "Technology", "Semiconductors", null, "NL0010273215"),
                MarketMapping.instrumentOf(d));
    }

    @Test
    void givesTheUnderlyingOfACfd() {
        var c = new Contract();
        c.conid(120549668);
        c.symbol("NVDA");
        c.secType("CFD");
        c.exchange("SMART");
        c.currency("USD");
        var d = new ContractDetails();
        d.contract(c);
        d.underConid(4815747);
        var instrument = MarketMapping.instrumentOf(d);
        assertEquals(4815747, instrument.underConId());
        assertNull(instrument.industry());
        assertNull(instrument.isin());
    }

    @Test
    void readsTheScannerParameterCodes() {
        var xml = """
                <ScanParameterResponse>
                  <InstrumentList><Instrument><name>US Stocks</name><type>STK</type></Instrument>
                    <Instrument><name>EU Stocks</name><type>STOCK.EU</type></Instrument></InstrumentList>
                  <LocationTree><Location><locationCode>STK.US</locationCode>
                    <LocationTree><Location><locationCode>STK.US.MAJOR</locationCode></Location></LocationTree></Location></LocationTree>
                  <ScanTypeList><ScanType><scanCode>TOP_PERC_GAIN</scanCode></ScanType><ScanType><scanCode>TOP_PERC_GAIN</scanCode></ScanType></ScanTypeList>
                </ScanParameterResponse>
                """;
        var p = MarketMapping.parseScannerParameters(xml);
        assertEquals(List.of("STK", "STOCK.EU"), p.instruments());
        assertEquals(List.of("STK.US", "STK.US.MAJOR"), p.locations());
        assertEquals(List.of("TOP_PERC_GAIN"), p.scanTypes());
    }

    @Test
    void refusesScannerXmlWithADoctype() {
        assertThrows(IllegalStateException.class,
                () -> MarketMapping.parseScannerParameters("<!DOCTYPE x [<!ENTITY e SYSTEM \"file:///etc/passwd\">]><x>&e;</x>"));
    }

    @Test
    void anExchangeRateIsTheMidpointElseTheLastElseTheClose() {
        assertEquals(1.17, MarketMapping.midpoint(new MarketMapping.Quote(0, 1.2, 1.1, 1.16, 1.18, "live")), 1e-9);
        assertEquals(1.2, MarketMapping.midpoint(new MarketMapping.Quote(0, 1.2, 1.1, null, 1.18, "live")));
        assertEquals(1.1, MarketMapping.midpoint(new MarketMapping.Quote(0, null, 1.1, -1.0, null, "frozen")));
        assertEquals(null, MarketMapping.midpoint(new MarketMapping.Quote(0, null, null, null, null, null)));
    }
}
