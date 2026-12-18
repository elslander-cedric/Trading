package trading.backend;

import java.util.Map;
import java.util.Set;

/**
 * Settings from environment variables, with defaults for this Mac. IB Gateway and this
 * service must both be on the loopback interface: nothing here is reachable from the network.
 */
public record Config(String ibHost, int ibPort, int ibClientId, String bindHost, int port) {

    static final Set<String> LOOPBACK = Set.of("127.0.0.1", "localhost", "::1");

    public static Config fromEnv(Map<String, String> env) {
        var config = new Config(
                env.getOrDefault("IB_HOST", "127.0.0.1"),
                intOf(env, "IB_PORT", 4001),
                intOf(env, "IB_CLIENT_ID", 1),
                "127.0.0.1",
                intOf(env, "BACKEND_PORT", 4100));
        if (!LOOPBACK.contains(config.ibHost())) {
            throw new IllegalArgumentException("IB_HOST must point at this machine (got \"" + config.ibHost() + "\").");
        }
        return config;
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
