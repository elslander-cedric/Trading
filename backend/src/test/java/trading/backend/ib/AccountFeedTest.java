package trading.backend.ib;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.ib.client.Contract;
import com.ib.client.ContractDetails;
import com.ib.client.Decimal;
import com.ib.client.DefaultEWrapper;
import com.ib.client.EClientSocket;
import com.ib.client.EJavaSignal;
import com.ib.client.Order;
import com.ib.client.TagValue;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;

class AccountFeedTest {

    /** Records the requests the feed sends instead of sending them. */
    static final class Recorder extends EClientSocket {
        final List<String> sent = new ArrayList<>();

        Recorder() {
            super(new DefaultEWrapper(), new EJavaSignal());
        }

        @Override public synchronized boolean isConnected() { return true; }
        @Override public synchronized void reqMarketDataType(int type) { sent.add("reqMarketDataType " + type); }
        @Override public synchronized void reqAccountUpdates(boolean subscribe, String account) { sent.add("reqAccountUpdates " + subscribe + " " + account); }
        @Override public synchronized void reqPnL(int id, String account, String model) { sent.add("reqPnL " + account); }
        @Override public synchronized void reqPnLSingle(int id, String account, String model, int conid) { sent.add("reqPnLSingle " + id + " " + conid); }
        @Override public synchronized void cancelPnLSingle(int id) { sent.add("cancelPnLSingle " + id); }
        @Override public synchronized void reqMktData(int id, Contract c, String ticks, boolean snapshot, boolean regulatory, List<TagValue> options) {
            sent.add("reqMktData " + id + " " + c.conid() + " " + c.exchange() + " snapshot=" + snapshot + " regulatory=" + regulatory);
        }
        @Override public synchronized void cancelMktData(int id) { sent.add("cancelMktData " + id); }
        @Override public synchronized void reqContractDetails(int id, Contract c) { sent.add("reqContractDetails " + id + " " + c.conid()); }
        @Override public synchronized void reqAllOpenOrders() { sent.add("reqAllOpenOrders"); }
    }

    @Test
    void subscribesOnceThenWatchesEachPositionAsItAppears() throws Exception {
        var client = new Recorder();
        var feed = new AccountFeed(client);
        var first = feed.snapshot("U1");
        feed.snapshot("U1");
        assertEquals(List.of("reqMarketDataType 4", "reqAccountUpdates true U1", "reqPnL U1", "reqAllOpenOrders"), client.sent);

        client.sent.clear();
        feed.onPortfolio(AccountBookTest.stock(756733, "SPY", "USD"), Decimal.get(10), 600, 6000, 550, 500, "U1");
        feed.onPortfolio(AccountBookTest.stock(756733, "SPY", "USD"), Decimal.get(10), 601, 6010, 550, 510, "U1");
        feed.onPortfolio(AccountBookTest.option(42), Decimal.get(-1), 5, -500, 600, 100, "U1");
        // Another account's updates are not ours.
        feed.onPortfolio(AccountBookTest.stock(7, "X", "USD"), Decimal.get(1), 1, 1, 1, 0, "U2");
        assertEquals(List.of(
                "reqPnLSingle 100001 756733",
                "reqMktData 100002 756733 SMART snapshot=false regulatory=false",
                "reqContractDetails 100003 756733",
                "reqPnLSingle 100004 42",
                "reqMktData 100005 42 SMART snapshot=false regulatory=false"), client.sent);

        feed.onPnlSingle(100001, 25, 6010);
        feed.onMarketDataType(100002, 3);
        var details = new ContractDetails();
        details.stockType("ETF");
        feed.onContractDetails(100003, details);
        feed.onContractDetailsEnd(100003);
        feed.onOptionComputation(100005, 83, 0.4, 0.5, 0.01, 0.02, -0.03);
        feed.onError(100005, 10167, "Requested market data is not subscribed. Displaying delayed market data.");
        feed.onAccountValue("NetLiquidation", "1000", "EUR", "U1");
        feed.onOpenOrderEnd();
        feed.onAccountDownloadEnd("U1");

        var snapshot = first.get(5, TimeUnit.SECONDS);
        assertEquals(List.of(), snapshot.openOrders());
        assertEquals(1000.0, snapshot.totals().netLiquidation());
        var spy = snapshot.positions().stream().filter(p -> p.conid() == 756733).findFirst().orElseThrow();
        assertEquals(25.0, spy.dailyPnl());
        assertEquals("ETF", spy.stockType());
        assertEquals("delayed", spy.marketData());
        var option = snapshot.positions().stream().filter(p -> p.conid() == 42).findFirst().orElseThrow();
        assertEquals(0.5, option.option().delta());
        assertNull(option.marketDataNote());

        client.sent.clear();
        feed.onPortfolio(AccountBookTest.option(42), Decimal.get(0), 5, 0, 0, 0, "U1");
        assertEquals(List.of("cancelPnLSingle 100004", "cancelMktData 100005"), client.sent);
    }

    @Test
    void keepsIbkrsReasonWhenMarketDataIsRefused() throws Exception {
        var client = new Recorder();
        var feed = new AccountFeed(client);
        var pending = feed.snapshot("U1");
        feed.onPortfolio(AccountBookTest.stock(1, "ASML", "EUR"), Decimal.get(1), 700, 700, 600, 100, "U1");
        assertTrue(feed.onError(100002, 354, "Requested market data is not subscribed."));
        assertFalse(feed.onError(5, 200, "No security definition"), "not one of the feed's requests");
        feed.onOpenOrderEnd();
        feed.onAccountDownloadEnd("U1");
        assertEquals("Requested market data is not subscribed.", pending.get(5, TimeUnit.SECONDS).positions().getFirst().marketDataNote());
    }

    @Test
    void listsOnlyOrdersThatAreStillWorking() throws Exception {
        var client = new Recorder();
        var feed = new AccountFeed(client);
        var pending = feed.snapshot("U1");
        feed.onOpenOrder(AccountBookTest.stock(1, "ASML", "EUR"), order(11, "BUY", "LMT", 650), "Submitted");
        feed.onOpenOrder(AccountBookTest.stock(2, "SPY", "USD"), order(12, "SELL", "MKT", Double.MAX_VALUE), "PreSubmitted");
        feed.onOpenOrder(AccountBookTest.stock(3, "X", "USD"), order(13, "BUY", "LMT", 1), "Filled");
        feed.onOpenOrderEnd();
        feed.onAccountDownloadEnd("U1");

        assertEquals(List.of(
                new PortfolioSnapshot.OpenOrder(11, "ASML", "BUY", "LMT", "Submitted", 5, 0, 650.0, "DAY"),
                new PortfolioSnapshot.OpenOrder(12, "SPY", "SELL", "MKT", "PreSubmitted", 5, 0, null, "DAY")),
                pending.get(5, TimeUnit.SECONDS).openOrders());
    }

    @Test
    void failsPendingSnapshotsAndStartsOverAfterADisconnect() {
        var client = new Recorder();
        var feed = new AccountFeed(client);
        var pending = feed.snapshot("U1");
        feed.onDisconnected();
        assertTrue(pending.isCompletedExceptionally());

        client.sent.clear();
        feed.snapshot("U1");
        assertEquals(List.of("reqMarketDataType 4", "reqAccountUpdates true U1", "reqPnL U1", "reqAllOpenOrders"), client.sent);
    }

    private static Order order(long permId, String action, String type, double limit) {
        var o = new Order();
        o.permId(permId);
        o.action(action);
        o.orderType(type);
        o.lmtPrice(limit);
        o.totalQuantity(Decimal.get(5));
        o.filledQuantity(Decimal.get(0));
        o.tif("DAY");
        return o;
    }
}
