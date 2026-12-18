package trading.backend;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.nio.file.Path;
import java.util.Map;
import org.junit.jupiter.api.Test;

class ConfigTest {

    @Test
    void defaultsToIbGatewaysLivePortOnThisMac() {
        assertEquals(new Config("127.0.0.1", 4001, 1, "127.0.0.1", 4100, Path.of("/Users/me/Library/Application Support/Trading App")),
                Config.fromEnv(Map.of("HOME", "/Users/me")));
    }

    @Test
    void readsOverrides() {
        var c = Config.fromEnv(Map.of("IB_PORT", "4002", "IB_CLIENT_ID", "7", "BACKEND_PORT", "4200"));
        assertEquals(4002, c.ibPort());
        assertEquals(7, c.ibClientId());
        assertEquals(4200, c.port());
        assertEquals(Path.of("/tmp/trading"), Config.fromEnv(Map.of("TRADING_DATA_DIR", "/tmp/trading")).dataDir());
    }

    @Test
    void refusesAnIbGatewayOnAnotherMachineAndBadNumbers() {
        assertThrows(IllegalArgumentException.class, () -> Config.fromEnv(Map.of("IB_HOST", "10.0.0.5")));
        assertThrows(IllegalArgumentException.class, () -> Config.fromEnv(Map.of("IB_PORT", "abc")));
    }
}
