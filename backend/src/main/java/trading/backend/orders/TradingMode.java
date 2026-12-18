package trading.backend.orders;

import java.time.Clock;
import java.util.List;
import java.util.Objects;
import java.util.function.Consumer;
import trading.backend.ib.ConnectionStatus;

/**
 * Read-only Mode or Trading Mode, for this backend process. It starts in Read-only Mode,
 * goes to Trading Mode only on an explicit request, and drops back to Read-only Mode
 * whenever the connection to IB Gateway changes: lost, closed, reconnected, or logged in
 * to another account. So every start and every reconnect begins read-only.
 */
public final class TradingMode {

    public static final String READ_ONLY = "read-only";
    public static final String TRADING = "trading";

    /**
     * @param mode    "read-only" or "trading"
     * @param account the account Trading Mode was entered for; null in Read-only Mode
     * @param since   ISO time of the last change
     * @param reason  why the mode last changed
     */
    public record State(String mode, String account, String since, String reason) {}

    private final Clock clock;
    private final Consumer<State> onChange;
    private State state;
    private String lastConnection;
    private List<String> lastAccounts = List.of();

    public TradingMode(Clock clock, Consumer<State> onChange) {
        this.clock = clock;
        this.onChange = onChange;
        this.state = new State(READ_ONLY, null, clock.instant().toString(), "The backend started.");
    }

    public synchronized State state() {
        return state;
    }

    public synchronized boolean isTrading() {
        return TRADING.equals(state.mode());
    }

    /** Enters Trading Mode for `account`. The caller has checked that orders may go to it. */
    public void trade(String account, String reason) {
        set(new State(TRADING, account, clock.instant().toString(), reason));
    }

    public void readOnly(String reason) {
        set(new State(READ_ONLY, null, clock.instant().toString(), reason));
    }

    /** Called on every connection status: any change of state or accounts ends Trading Mode. */
    public void onConnection(ConnectionStatus status) {
        boolean changed;
        synchronized (this) {
            changed = !status.state().equals(lastConnection) || !status.accounts().equals(lastAccounts);
            lastConnection = status.state();
            lastAccounts = status.accounts();
        }
        if (!changed) return;
        if (isTrading()) readOnly("The IB Gateway connection changed (" + status.state() + ").");
    }

    private void set(State next) {
        synchronized (this) {
            if (Objects.equals(next.mode(), state.mode()) && Objects.equals(next.account(), state.account())) return;
            state = next;
        }
        onChange.accept(next);
    }
}
