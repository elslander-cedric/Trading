package trading.backend.ib;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.ib.client.EClientSocket;
import java.lang.reflect.Modifier;
import java.util.Arrays;
import java.util.List;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;

class IbConnectionTest {

    @Test
    void theAllowListHasNoOrderRequestsBeforeStageTwo() {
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
        assertEquals(List.of("contracts", "dailyBars", "optionContracts", "optionParameters", "optionSnapshots", "scan", "scannerParameters", "search",
                "snapshots"), methods);
        assertTrue(methods.stream().noneMatch(n -> forbidden.matcher(n).find()), methods.toString());
    }

    @Test
    void nothingOutsideTheConnectionCanReachIbkrsClient() {
        for (var c : List.of(IbConnection.class, IbRequests.class, AccountFeed.class, IbMarketData.class)) {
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
