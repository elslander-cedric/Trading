package trading.backend;

import java.nio.file.Path;
import java.util.Map;
import java.util.Set;

/**
 * Settings from environment variables, with defaults for this Mac. IB Gateway and this
 * service must both be on the loopback interface: nothing here is reachable from the network.
 *
 * @param dataDir the data folder outside the repo (ADR 0003): `TRADING_DATA_DIR`, or
 *                ~/Library/Application Support/Trading App. It holds the order settings and
 *                the Order Journal.
 */
public record Config(String ibHost, int ibPort, int ibClientId, String bindHost, int port, Path dataDir) {

    static final Set<String> LOOPBACK = Set.of("127.0.0.1", "localhost", "::1");

    public static Config fromEnv(Map<String, String> env) {
        var config = new Config(
                env.getOrDefault("IB_HOST", "127.0.0.1"),
                intOf(env, "IB_PORT", 4001),
                intOf(env, "IB_CLIENT_ID", 1),
                "127.0.0.1",
                intOf(env, "BACKEND_PORT", 4100),
                dataDirOf(env));
        if (!LOOPBACK.contains(config.ibHost())) {
            throw new IllegalArgumentException("IB_HOST must point at this machine (got \"" + config.ibHost() + "\").");
        }
        return config;
    }

    private static Path dataDirOf(Map<String, String> env) {
        var dir = env.get("TRADING_DATA_DIR");
        if (dir != null && !dir.isBlank()) return Path.of(dir);
        return Path.of(env.getOrDefault("HOME", System.getProperty("user.home")), "Library", "Application Support", "Trading App");
    }

    private static int intOf(Map<String, String> env, String key, int fallback) {
        var value = env.get(key);
        if (value == null || value.isBlank()) return fallback;
        try {
            return Integer.parseInt(value.trim());
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException(key + " must be a number (got \"" + value + "\").");
        }
    }
}
