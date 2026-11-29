package trading.backend.ib;

/**
 * What IB Gateway's error and notice codes mean for the connection. IBKR reports
 * status changes (such as its own connection dropping) through the same error callback
 * as real errors, so they are sorted here.
 */
public final class IbNotices {

    public enum Kind {
        /** 1100: IB Gateway lost its connection to IBKR. */
        CONNECTION_LOST,
        /** 1101, 1102: IB Gateway's connection to IBKR is back. */
        CONNECTION_RESTORED,
        /** 502, 504: this service could not reach IB Gateway, or is not connected. */
        NOT_CONNECTED,
        /** 2103-2108, 2119, 2157, 2158: data farm status notices, informational. */
        FARM_STATUS,
        /** Anything else: an error about one request. */
        REQUEST_ERROR,
    }

    private IbNotices() {}

    public static Kind classify(int code) {
        return switch (code) {
            case 1100 -> Kind.CONNECTION_LOST;
            case 1101, 1102 -> Kind.CONNECTION_RESTORED;
            case 502, 504 -> Kind.NOT_CONNECTED;
            case 2103, 2104, 2105, 2106, 2107, 2108, 2119, 2157, 2158 -> Kind.FARM_STATUS;
            default -> Kind.REQUEST_ERROR;
        };
    }
}
