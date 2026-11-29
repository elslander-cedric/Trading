package trading.backend.ib;

import java.util.List;

/**
 * The connection to IB Gateway as the app sees it.
 *
 * @param state         "disconnected", "connecting", "connected" or "lost" (IB Gateway is up,
 *                      but has lost its own connection to IBKR)
 * @param accounts      the accounts the login can see, once connected
 * @param serverVersion IB Gateway's API version, 0 until connected
 * @param since         ISO time of the last state change
 * @param message       the latest notice from IB Gateway or the connection, if any
 */
public record ConnectionStatus(
        String state, String ibHost, int ibPort, List<String> accounts, int serverVersion, String since, String message) {

    public static ConnectionStatus initial(String host, int port, String now) {
        return new ConnectionStatus("disconnected", host, port, List.of(), 0, now, null);
    }

    public ConnectionStatus withState(String newState, String now, String newMessage) {
        boolean changed = !newState.equals(state);
        return new ConnectionStatus(
                newState,
                ibHost,
                ibPort,
                "disconnected".equals(newState) ? List.of() : accounts,
                "disconnected".equals(newState) ? 0 : serverVersion,
                changed ? now : since,
                newMessage);
    }

    public ConnectionStatus withAccounts(List<String> newAccounts) {
        return new ConnectionStatus(state, ibHost, ibPort, List.copyOf(newAccounts), serverVersion, since, message);
    }

    public ConnectionStatus withServerVersion(int version) {
        return new ConnectionStatus(state, ibHost, ibPort, accounts, version, since, message);
    }
}
