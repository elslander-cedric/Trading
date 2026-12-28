package trading.backend.ib;

import com.ib.client.ContractDetails;
import java.io.StringReader;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import javax.xml.XMLConstants;
import javax.xml.parsers.DocumentBuilderFactory;
import org.w3c.dom.Element;
import org.w3c.dom.NodeList;
import org.xml.sax.InputSource;

/**
 * IBKR's market data callbacks turned into the app-level JSON the Next.js server receives.
 * Pure: no connection, so it can be tested without IB Gateway.
 */
public final class MarketMapping {

    private MarketMapping() {}

    /**
     * A listed contract. `stockType` is "ETF" for ETFs, "COMMON", "ADR", "REIT" and so on for Stocks.
     * `industry` and `category` are IBKR's classification, such as "Technology" and "Semiconductors";
     * null when IBKR gives none, as for ETFs and CFDs. `underConId` is the Underlying of an Option or CFD.
     * `isin` is null when IBKR doesn't share it.
     */
    public record Instrument(int conId, String symbol, String name, String secType, String exchange, String currency, String stockType,
            String industry, String category, Integer underConId, String isin) {}

    /**
     * One market data snapshot. Prices are null when IBKR sent none. `close` is the previous
     * day's close. `dataType` is "real-time", "frozen", "delayed" or "delayed-frozen".
     */
    public record Quote(int conId, Double last, Double close, Double bid, Double ask, String dataType) {}

    /** One daily bar; `date` is YYYY-MM-DD. */
    public record DailyBar(String date, double open, double high, double low, double close, double volume) {}

    /** One scanner result, in the scanner's order (rank 0 first). */
    public record ScanRow(int rank, int conId, String symbol, String secType, String exchange, String currency) {}

    /**
     * One scan's results. `precise` is false when IBKR warned (code 492) that, without a
     * real-time subscription for the market, the results are not exact.
     */
    public record ScanResult(List<ScanRow> rows, boolean precise) {}

    /** What the scanner offers: instrument types, location codes and scan codes. */
    public record ScannerParameters(List<String> instruments, List<String> locations, List<String> scanTypes) {}

    /** The middle of bid and ask, else the last price, else the close. Null when there is none. */
    static Double midpoint(Quote q) {
        if (q.bid() != null && q.ask() != null && q.bid() > 0 && q.ask() > 0) return (q.bid() + q.ask()) / 2;
        if (q.last() != null && q.last() > 0) return q.last();
        return q.close() != null && q.close() > 0 ? q.close() : null;
    }

    static Instrument instrumentOf(ContractDetails d) {
        var c = d.contract();
        String exchange = blankToNull(c.primaryExch()) != null ? c.primaryExch() : c.exchange();
        String name = blankToNull(d.longName()) != null ? d.longName() : c.symbol();
        return new Instrument(c.conid(), c.symbol(), name, c.getSecType(), exchange, c.currency(), blankToNull(d.stockType()),
                blankToNull(d.industry()), blankToNull(d.category()), d.underConid() > 0 ? d.underConid() : null, isinOf(d));
    }

    private static String isinOf(ContractDetails d) {
        if (d.secIdList() == null) return null;
        return d.secIdList().stream().filter(t -> "ISIN".equals(t.m_tag)).map(t -> blankToNull(t.m_value)).filter(v -> v != null).findFirst().orElse(null);
    }

    /** IBKR's market data types: 1 real-time, 2 frozen, 3 delayed, 4 delayed and frozen. */
    static String dataTypeName(int type) {
        return switch (type) {
            case 1 -> "real-time";
            case 2 -> "frozen";
            case 3 -> "delayed";
            case 4 -> "delayed-frozen";
            default -> null;
        };
    }

    /** Daily bars come as "20261217", or with a time after it. */
    static String barDate(String time) {
        String digits = time.trim();
        if (digits.length() < 8 || !digits.substring(0, 8).chars().allMatch(Character::isDigit)) {
            throw new IllegalArgumentException("Unexpected bar date \"" + time + "\".");
        }
        return digits.substring(0, 4) + "-" + digits.substring(4, 6) + "-" + digits.substring(6, 8);
    }

    /**
     * Error codes that are notices about a request rather than its failure: 10167 and 10090
     * (delayed or partial market data shown), 492 (scanner results not precise without a
     * real-time subscription) and the 2100-2199 warnings.
     */
    static boolean isNotice(int code) {
        return (code >= 2100 && code < 2200) || code == 10167 || code == 10090 || code == 492;
    }

    /** IBKR sends -1 (and sometimes 0) for a price it doesn't have. */
    static Double price(double value) {
        return Double.isFinite(value) && value > 0 ? value : null;
    }

    /** Collects one snapshot's ticks. Real-time ticks win over delayed ones. */
    static final class QuoteBuilder {
        private Double last, close, bid, ask;
        private Double delayedLast, delayedClose, delayedBid, delayedAsk;
        private String dataType;

        void tick(int field, double value) {
            Double p = price(value);
            if (p == null) return;
            switch (field) {
                case 1 -> bid = p;
                case 2 -> ask = p;
                case 4 -> last = p;
                case 9 -> close = p;
                case 66 -> delayedBid = p;
                case 67 -> delayedAsk = p;
                case 68 -> delayedLast = p;
                case 75 -> delayedClose = p;
                default -> { }
            }
        }

        void dataType(int type) {
            dataType = dataTypeName(type);
        }

        Quote build(int conId) {
            return new Quote(conId, or(last, delayedLast), or(close, delayedClose), or(bid, delayedBid), or(ask, delayedAsk), dataType);
        }

        private static Double or(Double a, Double b) {
            return a != null ? a : b;
        }
    }

    /** The scanner's parameter XML, reduced to the codes the app can use. */
    static ScannerParameters parseScannerParameters(String xml) {
        try {
            var factory = DocumentBuilderFactory.newInstance();
            factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
            factory.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
            var builder = factory.newDocumentBuilder();
            builder.setErrorHandler(new org.xml.sax.helpers.DefaultHandler());
            var doc = builder.parse(new InputSource(new StringReader(xml)));
            var instruments = new ArrayList<String>();
            NodeList list = doc.getElementsByTagName("Instrument");
            for (int i = 0; i < list.getLength(); i++) {
                var type = childText((Element) list.item(i), "type");
                if (type != null) instruments.add(type);
            }
            return new ScannerParameters(
                    distinct(instruments), distinct(texts(doc.getElementsByTagName("locationCode"))), distinct(texts(doc.getElementsByTagName("scanCode"))));
        } catch (Exception e) {
            throw new IllegalStateException("IB Gateway sent scanner parameters that could not be read.", e);
        }
    }

    private static String childText(Element parent, String tag) {
        for (var n = parent.getFirstChild(); n != null; n = n.getNextSibling()) {
            if (n instanceof Element e && e.getTagName().equals(tag)) return e.getTextContent().trim();
        }
        return null;
    }

    private static List<String> texts(NodeList nodes) {
        var out = new ArrayList<String>();
        for (int i = 0; i < nodes.getLength(); i++) out.add(nodes.item(i).getTextContent().trim());
        return out;
    }

    private static List<String> distinct(List<String> values) {
        return List.copyOf(new LinkedHashSet<>(values.stream().filter(s -> !s.isEmpty()).toList()));
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s;
    }
}
