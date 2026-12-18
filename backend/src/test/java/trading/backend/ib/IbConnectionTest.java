package trading.backend.ib;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.ib.client.EClientSocket;
import java.lang.reflect.Modifier;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.List;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;

class IbConnectionTest {

    @Test
    void theReadOnlyAllowListHasNoOrderRequests() {
        var forbidden = Pattern.compile("(?i)order|exercise|cancel|transmit|fa|allocation");
        var methods = Arrays.stream(IbRequests.class.getDeclaredMethods())
                .filter(m -> Modifier.isPublic(m.getModifiers()))
                .map(m -> m.getName())
                .toList();
        assertEquals(List.of("account", "currentTime", "newsHeadlines", "newsProviders"), methods.stream().sorted().toList());
        assertTrue(methods.stream().noneMatch(n -> forbidden.matcher(n).find()), methods.toString());
        var feed = Arrays.stream(AccountFeed.class.getDeclaredMethods())
                .filter(m -> Modifier.isPublic(m.getModifiers()))
                .map(m -> m.getName())
                .toList();
        assertEquals(List.of("snapshot"), feed);
    }

    @Test
    void theMarketDataRequestsAreReadOnly() {
        var forbidden = Pattern.compile("(?i)order|exercise|transmit|fa|allocation");
        var methods = Arrays.stream(IbMarketData.class.getDeclaredMethods())
                .filter(m -> Modifier.isPublic(m.getModifiers()))
                .map(m -> m.getName())
                .sorted()
                .toList();
        assertEquals(List.of("contracts", "dailyBars", "exchangeRate", "optionContracts", "optionParameters", "optionSnapshots", "scan", "scannerParameters",
                "search", "snapshots"), methods);
        assertTrue(methods.stream().noneMatch(n -> forbidden.matcher(n).find()), methods.toString());
    }

    @Test
    void orderRequestsExistOnlyInIbOrders() throws Exception {
        var methods = Arrays.stream(IbOrders.class.getDeclaredMethods())
                .filter(m -> Modifier.isPublic(m.getModifiers()))
                .map(m -> m.getName())
                .sorted()
                .toList();
        assertEquals(List.of("cancelOrder", "contracts", "listen", "openOrders", "placeOrder", "whatIf"), methods);
        // No other source file calls IBKR's order methods.
        var orderCalls = Pattern.compile("\\.(placeOrder|cancelOrder|reqGlobalCancel|exerciseOptions)\\(");
        try (var files = Files.walk(Path.of("src/main/java"))) {
            var callers = files.filter(f -> f.toString().endsWith(".java"))
                    .filter(f -> {
                        try {
                            return Files.readAllLines(f).stream().anyMatch(l -> l.contains("client.") && orderCalls.matcher(l).find());
                        } catch (java.io.IOException e) {
                            throw new java.io.UncheckedIOException(e);
                        }
                    })
                    .map(f -> f.getFileName().toString())
                    .toList();
            assertEquals(List.of("IbOrders.java"), callers);
        }
    }

    @Test
    void ibOrdersBuildsOnlyLimitOrders() {
        var market = new trading.backend.orders.OrderTicket("BUY", 1, "MKT", null, "DAY", 1, null, null);
        assertThrows(IllegalArgumentException.class, () -> IbOrders.orderOf(market, "DU1", null));
        var noPrice = new trading.backend.orders.OrderTicket("BUY", 1, "LMT", null, "DAY", 1, null, null);
        assertThrows(IllegalArgumentException.class, () -> IbOrders.orderOf(noPrice, "DU1", null));
        var order = IbOrders.orderOf(new trading.backend.orders.OrderTicket("SELL", 3, "LMT", 1.25, "GTC", 1, null, null), "DU1", "ref-1");
        assertEquals("LMT", order.getOrderType());
        assertEquals(1.25, order.lmtPrice());
        assertEquals("SELL", order.getAction());
        assertEquals("GTC", order.getTif());
        assertEquals("ref-1", order.orderRef());
        assertFalse(order.whatIf());
    }

    @Test
    void ibOrdersBuildsACombosContractFromItsLegs() {
        var legs = List.of(new trading.backend.orders.OrderTicket.Leg(11, "BUY", 1), new trading.backend.orders.OrderTicket.Leg(12, "SELL", 1));
        var t = new trading.backend.orders.OrderTicket("BUY", 1, "LMT", 2.0, "DAY", null, legs, null);
        var info = new trading.backend.orders.ContractInfo(11, "OPT", "AAPL", "AAPL C", "USD", "SMART", 100, "C", 200, "20270115", 265598, "AAPL");
        var c = IbOrders.contractOf(t, List.of(info, info));
        assertEquals("BAG", c.getSecType());
        assertEquals("AAPL", c.symbol());
        assertEquals(2, c.comboLegs().size());
        assertEquals("SELL", c.comboLegs().get(1).getAction());
    }

    @Test
    void aWhatIfWaitsForIbkrsFiguresAndKeepsTheEarlierWarning() {
        var warningOnly = new trading.backend.orders.WhatIf("PreSubmitted", null, null, null, null, null, null, null, null, null, null, "limit far away");
        assertFalse(IbOrders.hasFigures(warningOnly));
        var figures = new trading.backend.orders.WhatIf("PreSubmitted", 1016.73, 924.3, 0.0, 1016.73, 924.3, "EUR", 1.0, null, null, "USD", null);
        assertTrue(IbOrders.hasFigures(figures));
        assertEquals("limit far away", IbOrders.withWarning(figures, warningOnly.warning()).warning());
    }

    @Test
    void readsIbkrsWhatIfNumbers() {
        assertEquals(1234.5, IbOrders.number("1234.5"));
        assertEquals(null, IbOrders.number(String.valueOf(Double.MAX_VALUE)));
        assertEquals(null, IbOrders.number(""));
    }

    @Test
    void nothingOutsideTheConnectionCanReachIbkrsClient() {
        for (var c : List.of(IbConnection.class, IbRequests.class, AccountFeed.class, IbMarketData.class, IbOrders.class)) {
            for (var m : c.getMethods()) assertFalse(EClientSocket.class.isAssignableFrom(m.getReturnType()), c + "." + m.getName());
            for (var f : c.getDeclaredFields()) {
                if (EClientSocket.class.isAssignableFrom(f.getType())) assertTrue(Modifier.isPrivate(f.getModifiers()), f.toString());
            }
        }
    }

    @Test
    void sortsIbkrNoticesFromErrors() {
        assertEquals(IbNotices.Kind.CONNECTION_LOST, IbNotices.classify(1100));
        assertEquals(IbNotices.Kind.CONNECTION_RESTORED, IbNotices.classify(1102));
        assertEquals(IbNotices.Kind.NOT_CONNECTED, IbNotices.classify(502));
        assertEquals(IbNotices.Kind.FARM_STATUS, IbNotices.classify(2104));
        assertEquals(IbNotices.Kind.REQUEST_ERROR, IbNotices.classify(200));
    }

    @Test
    void statusKeepsItsSinceUntilTheStateChangesAndForgetsAccountsOnDisconnect() {
        var s = ConnectionStatus.initial("127.0.0.1", 4001, "t0")
                .withState("connected", "t1", null)
                .withAccounts(List.of("U1"))
                .withServerVersion(200);
        assertEquals("t1", s.withState("connected", "t2", "farm ok").since());
        var down = s.withState("disconnected", "t3", "gone");
        assertEquals("t3", down.since());
        assertEquals(List.of(), down.accounts());
        assertEquals(0, down.serverVersion());
    }
}
