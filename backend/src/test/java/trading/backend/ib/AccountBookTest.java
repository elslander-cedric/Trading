package trading.backend.ib;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import com.ib.client.Contract;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class AccountBookTest {

    static Contract stock(int conid, String symbol, String currency) {
        var c = new Contract();
        c.conid(conid);
        c.symbol(symbol);
        c.localSymbol(symbol);
        c.secType("STK");
        c.currency(currency);
        c.primaryExch("NASDAQ");
        return c;
    }

    static Contract option(int conid) {
        var c = new Contract();
        c.conid(conid);
        c.symbol("AAPL");
        c.localSymbol("AAPL  270115C00250000");
        c.secType("OPT");
        c.currency("USD");
        c.lastTradeDateOrContractMonth("20270115");
        c.strike(250);
        c.right("C");
        c.multiplier("100");
        return c;
    }

    /** The account values IB Gateway sent for the paper account on 2026-12-18, trimmed. */
    static AccountBook paperAccount() {
        var book = new AccountBook();
        book.accountValue("NetLiquidation", "1000934.48", "EUR");
        book.accountValue("TotalCashValue", "1000053.22", "EUR");
        book.accountValue("BuyingPower", "6672896.53", "EUR");
        book.accountValue("AvailableFunds", "1000934.48", "EUR");
        book.accountValue("$LEDGER-CashBalance", "1000053.22", "BASE");
        book.accountValue("$LEDGER-CashBalance", "1000053.22", "EUR");
        book.accountValue("$LEDGER-UnrealizedPnL", "0.00", "BASE");
        book.accountValue("$LEDGER-ExchangeRate", "1.00", "BASE");
        book.accountValue("$LEDGER-ExchangeRate", "1.00", "EUR");
        book.accountValue("AccountCode", "DUR401751", "");
        book.accountTime("13:52");
        return book;
    }

    @Test
    void readsTotalsAndCashFromTheLedger() {
        var book = paperAccount();
        book.accountValue("$LEDGER-CashBalance", "-250.5", "USD");
        book.accountValue("$LEDGER-ExchangeRate", "0.91", "USD");
        book.accountValue("$LEDGER-CashBalance", "0.00", "GBP");
        book.accountPnl(12.5);

        var s = book.snapshot("DUR401751", List.of());

        assertEquals("EUR", s.baseCurrency());
        assertEquals("13:52", s.updatedAt());
        assertEquals(new PortfolioSnapshot.Totals(1000934.48, 1000053.22, 0.0, 12.5, 6672896.53, 1000934.48), s.totals());
        assertEquals(Map.of("EUR", 1.0, "USD", 0.91), s.exchangeRates());
        // Zero balances are left out; BASE is a total, not a currency.
        assertEquals(List.of(new PortfolioSnapshot.Cash("EUR", 1000053.22, 1.0), new PortfolioSnapshot.Cash("USD", -250.5, 0.91)), s.cash());
    }

    @Test
    void leavesUnreportedValuesNullRatherThanZero() {
        var s = new AccountBook().snapshot("U1", null);
        assertNull(s.totals().netLiquidation());
        assertNull(s.totals().dailyPnl());
        assertNull(s.openOrders());
        // IBKR's "no value" marker.
        var book = paperAccount();
        book.accountPnl(Double.MAX_VALUE);
        assertNull(book.snapshot("U1", List.of()).totals().dailyPnl());
    }

    @Test
    void mapsAStockPositionWithItsDailyPnlAndStockType() {
        var book = paperAccount();
        assertEquals(AccountBook.Change.OPENED, book.portfolio(stock(756733, "SPY", "USD"), 10, 600, 6000, 550, 500));
        assertEquals(AccountBook.Change.UPDATED, book.portfolio(stock(756733, "SPY", "USD"), 10, 601, 6010, 550, 510));
        book.positionPnl(756733, 25, 6010);
        book.stockType(756733, "ETF");
        book.marketDataType(756733, 2);

        var p = book.snapshot("U1", List.of()).positions().getFirst();

        assertEquals(new PortfolioSnapshot.Position(756733, "SPY", "SPY", "STK", "ETF", "USD", "NASDAQ",
                10, 601, 6010, 550, 1, 510, 25.0, null, "frozen", null), p);
    }

    @Test
    void placesDailyPnlInThePositionsOwnCurrency() {
        var book = paperAccount();
        book.accountValue("$LEDGER-ExchangeRate", "0.9", "USD");
        book.portfolio(stock(1, "SPY", "USD"), 10, 600, 6000, 550, 500);
        book.positionPnl(1, 50, 6000);
        assertEquals(50.0, book.snapshot("U1", List.of()).positions().getFirst().dailyPnl());
        // Reported in the Base Currency: converted back.
        book.positionPnl(1, 45, 5400);
        assertEquals(50.0, book.snapshot("U1", List.of()).positions().getFirst().dailyPnl(), 1e-9);
        // Neither: left unknown rather than guessed.
        book.positionPnl(1, 45, 100);
        assertNull(book.snapshot("U1", List.of()).positions().getFirst().dailyPnl());
    }

    @Test
    void givesOptionsTheirContractTheAveragePricePerShareAndTheModelGreeks() {
        var book = paperAccount();
        book.portfolio(option(1), -2, 5, -1000, 600, 200);
        // Bid/ask computations (10-12, 80-82) are ignored; only the model counts.
        book.optionComputation(1, 80, Double.MAX_VALUE, Double.MAX_VALUE, Double.MAX_VALUE, Double.MAX_VALUE, Double.MAX_VALUE);
        book.optionComputation(1, 83, 0.414, 0.9927, 0.0005, 0.0208, -0.0454);

        var p = book.snapshot("U1", List.of()).positions().getFirst();

        assertEquals(6, p.averagePrice());
        assertEquals(100, p.multiplier());
        assertEquals(new PortfolioSnapshot.Option("AAPL", "20270115", "C", 250, 0.9927, 0.0005, -0.0454, 0.0208, 0.414), p.option());
    }

    @Test
    void unknownGreeksStayNull() {
        var book = paperAccount();
        book.portfolio(option(1), 1, 5, 500, 400, 100);
        book.optionComputation(1, 13, -1, -2, Double.MAX_VALUE, Double.MAX_VALUE, Double.MAX_VALUE);
        var o = book.snapshot("U1", List.of()).positions().getFirst().option();
        assertEquals(new PortfolioSnapshot.Option("AAPL", "20270115", "C", 250, null, null, null, null, null), o);
    }

    @Test
    void dropsAPositionOnceIbkrReportsItClosed() {
        var book = paperAccount();
        book.portfolio(stock(1, "ASML", "EUR"), 10, 700, 7000, 600, 1000);
        book.positionPnl(1, 5, 7000);
        assertEquals(AccountBook.Change.CLOSED, book.portfolio(stock(1, "ASML", "EUR"), 0, 700, 0, 0, 0));
        assertEquals(List.of(), book.snapshot("U1", List.of()).positions());
        // Later zero-quantity reports for it change nothing.
        assertEquals(AccountBook.Change.UPDATED, book.portfolio(stock(1, "ASML", "EUR"), 0, 700, 0, 0, 0));
        book.positionPnl(1, 5, 7000);
        book.portfolio(stock(1, "ASML", "EUR"), 1, 700, 700, 700, 0);
        assertNull(book.snapshot("U1", List.of()).positions().getFirst().dailyPnl());
    }
}
