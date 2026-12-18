package trading.backend.orders;

import java.util.List;
import java.util.Map;
import trading.backend.ib.PortfolioSnapshot;

/** Accounts, contracts and tickets for the order tests. */
final class Fixtures {

    static final int AAPL = 265598;
    static final OrderSettings LIMIT_5000_EUR = new OrderSettings(5000.0, "EUR", false, null);

    private Fixtures() {}

    /** A EUR Account with 100,000 EUR and `cashUsd` USD in cash. */
    static PortfolioSnapshot account(double cashUsd, List<PortfolioSnapshot.Position> positions) {
        return new PortfolioSnapshot("DU1", "EUR", "12:00",
                new PortfolioSnapshot.Totals(200_000.0, 100_000.0 + cashUsd * 0.9, 0.0, 0.0, 200_000.0, 50_000.0),
                Map.of("EUR", 1.0, "USD", 0.9),
                List.of(new PortfolioSnapshot.Cash("EUR", 100_000, 1.0), new PortfolioSnapshot.Cash("USD", cashUsd, 0.9)), positions, List.of());
    }

    static PortfolioSnapshot account(List<PortfolioSnapshot.Position> positions) {
        return account(0, positions);
    }

    static PortfolioSnapshot.Position stock(int conid, String symbol, double quantity) {
        return new PortfolioSnapshot.Position(conid, symbol, symbol, "STK", "COMMON", "USD", "NASDAQ", quantity, 100, quantity * 100, 90, 1, 0, null, null, "live", null);
    }

    static PortfolioSnapshot.Position shortPut(int conid, String underlying, double strike, double contracts) {
        return new PortfolioSnapshot.Position(conid, underlying, underlying + " P" + strike, "OPT", null, "USD", "SMART", -contracts, 1, -100, 1, 100, 0, null,
                new PortfolioSnapshot.Option(underlying, "20270115", "P", strike, null, null, null, null, null), "live", null);
    }

    static PortfolioSnapshot.Position shortCall(int conid, String underlying, double strike, double contracts) {
        return new PortfolioSnapshot.Position(conid, underlying, underlying + " C" + strike, "OPT", null, "USD", "SMART", -contracts, 1, -100, 1, 100, 0, null,
                new PortfolioSnapshot.Option(underlying, "20270115", "C", strike, null, null, null, null, null), "live", null);
    }

    static ContractInfo stockInfo(int conid, String symbol) {
        return new ContractInfo(conid, "STK", symbol, symbol, "USD", "SMART", 1, null, 0, null, 0, null);
    }

    static ContractInfo option(int conid, String right, double strike) {
        return option(conid, right, strike, "20270115");
    }

    static ContractInfo option(int conid, String right, double strike, String expiry) {
        return new ContractInfo(conid, "OPT", "AAPL", "AAPL " + expiry + " " + right + strike, "USD", "SMART", 100, right, strike, expiry, AAPL, "AAPL");
    }

    static OrderTicket limit(String action, int quantity, double price, int conId) {
        return new OrderTicket(action, quantity, "LMT", price, "DAY", conId, null, null);
    }

    static OrderTicket combo(String action, int quantity, double price, OrderTicket.Leg... legs) {
        return new OrderTicket(action, quantity, "LMT", price, "DAY", null, List.of(legs), null);
    }

    static OrderTicket.Leg leg(int conId, String action) {
        return new OrderTicket.Leg(conId, action, 1);
    }

    static WorkingOrder workingSell(int conId, String secType, String right, double remaining) {
        return new WorkingOrder(5, 55, 1, null, conId, secType, "AAPL", "AAPL", "USD", right, right == null ? 0 : 200, "OPT".equals(secType) ? 100 : 1,
                "SELL", "LMT", remaining, remaining, 1.0, "DAY", "Submitted");
    }
}
