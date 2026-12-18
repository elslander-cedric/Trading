package trading.backend.orders;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;
import trading.backend.ib.ConnectionStatus;

class TradingModeTest {

    private final List<TradingMode.State> changes = new ArrayList<>();
    private final TradingMode mode = new TradingMode(Clock.fixed(Instant.parse("2026-12-18T10:00:00Z"), ZoneOffset.UTC), changes::add);
    private final ConnectionStatus connected = ConnectionStatus.initial("127.0.0.1", 4002, "t0").withState("connected", "t1", null).withAccounts(List.of("DU1"));

    @Test
    void startsReadOnly() {
        assertFalse(mode.isTrading());
        assertEquals(TradingMode.READ_ONLY, mode.state().mode());
    }

    @Test
    void entersTradingModeOnlyWhenAsked() {
        mode.onConnection(connected);
        assertFalse(mode.isTrading());
        mode.trade("DU1", "asked");
        assertTrue(mode.isTrading());
        assertEquals("DU1", mode.state().account());
        assertEquals(1, changes.size());
    }

    @Test
    void dropsToReadOnlyWhenTheConnectionIsLostOrComesBack() {
        mode.onConnection(connected);
        mode.trade("DU1", "asked");
        mode.onConnection(connected.withState("lost", "t2", "1100"));
        assertFalse(mode.isTrading());

        mode.trade("DU1", "asked");
        mode.onConnection(connected.withState("connected", "t3", "1102"));
        assertFalse(mode.isTrading(), "a reconnect begins read-only");

        mode.trade("DU1", "asked");
        mode.onConnection(connected.withState("disconnected", "t4", "closed"));
        assertFalse(mode.isTrading());
    }

    @Test
    void dropsToReadOnlyWhenTheAccountChanges() {
        mode.onConnection(connected);
        mode.trade("DU1", "asked");
        mode.onConnection(connected.withAccounts(List.of("U2")));
        assertFalse(mode.isTrading());
    }

    @Test
    void staysInTradingModeOnARepeatedStatus() {
        mode.onConnection(connected);
        mode.trade("DU1", "asked");
        mode.onConnection(connected.withState("connected", "t5", "farm ok"));
        assertTrue(mode.isTrading());
    }
}
