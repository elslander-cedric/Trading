import type { BackendQuote, MarketDataType } from "../backend/market";
import { num, pct } from "../format";
import { atr, ema, last, range, rsi, volumeRatio, type Bar } from "./indicators";
import type { EvidenceItem, EvidenceVersion, IdeaInstrument } from "./model";

/**
 * The Research Checklist's IBKR-based steps, as pure functions: backend data in,
 * Evidence out. Every item states a fact with its source and time, and never a verdict.
 */

export type Quote = {
  last: number | null;
  /** Today's change as a fraction (0.012 = +1.2%). */
  changePct: number | null;
  /** "R" (real-time), "D" (delayed), "Z" (frozen) or "Y" (frozen, delayed), as Client Portal's field 6509 had it. */
  availability: string | null;
  /**
   * The next earnings date, e.g. "01/28/2027 Aftr Mkt". IB Gateway has no free source for it
   * (ADR 0005), so it is always null now; the parsing and the warning stay for when one exists.
   */
  nextEarnings: string | null;
};

const AVAILABILITY_CODE: Record<MarketDataType, string> = { "real-time": "R", delayed: "D", frozen: "Z", "delayed-frozen": "Y" };

/** A backend snapshot as a Quote. Today's change is against the previous close. Without a last price, the close stands in. */
export function toQuote(q: BackendQuote | undefined): Quote | null {
  if (!q) return null;
  const changePct = q.last !== null && q.close !== null && q.close > 0 ? q.last / q.close - 1 : null;
  return {
    last: q.last ?? q.close,
    changePct,
    availability: q.dataType ? AVAILABILITY_CODE[q.dataType] : null,
    nextEarnings: null,
  };
}

export type Mover = { symbol: string; changePct: number | null };

export type ChecklistInput = {
  instrument: IdeaInstrument;
  now: Date;
  quote: Quote | null;
  /** About two years of daily bars, oldest first. */
  bars: Bar[];
  benchmarks: { name: string; quote: Quote | null; bars: Bar[] }[];
  vix: Quote | null;
  movers: { label: string; gainers: Mover[]; losers: Mover[] } | null;
};

// --- Markets the scanner covers, keyed by a listing exchange ---

export type ScanMarket = { instrument: string; location: string; label: string };

export const SCAN_MARKETS: Record<string, ScanMarket> = {
  US: { instrument: "STK", location: "STK.US.MAJOR", label: "US major exchanges" },
  AEB: { instrument: "STOCK.EU", location: "STK.EU.AEB", label: "Euronext Amsterdam" },
  SBF: { instrument: "STOCK.EU", location: "STK.EU.SBF", label: "Euronext Paris" },
  IBIS: { instrument: "STOCK.EU", location: "STK.EU.IBIS", label: "Xetra" },
  LSE: { instrument: "STOCK.EU", location: "STK.EU.LSE", label: "London" },
  EBS: { instrument: "STOCK.EU", location: "STK.EU.EBS", label: "SIX Swiss" },
  BVME: { instrument: "STOCK.EU", location: "STK.EU.BVME", label: "Borsa Italiana" },
  BM: { instrument: "STOCK.EU", location: "STK.EU.BM", label: "Madrid" },
  VSE: { instrument: "STOCK.EU", location: "STK.EU.VSE", label: "Vienna" },
  SFB: { instrument: "STOCK.EU", location: "STK.EU.SFB", label: "Stockholm" },
};

const US_EXCHANGES = new Set(["NASDAQ", "NYSE", "ARCA", "AMEX", "BATS", "IEX"]);

/** The scanner market for an Instrument's listing exchange, or null when the scanner has none. */
export function scanMarketFor(exchange: string): ScanMarket | null {
  if (US_EXCHANGES.has(exchange)) return SCAN_MARKETS.US;
  if (exchange === "LSEETF") return SCAN_MARKETS.LSE;
  if (exchange === "IBIS2") return SCAN_MARKETS.IBIS;
  return SCAN_MARKETS[exchange] ?? null;
}

// --- Parsing IBKR values ---

const AVAILABILITY: Record<string, string> = {
  R: "real-time",
  D: "delayed",
  Z: "frozen (last close)",
  Y: "frozen, delayed",
  N: "not subscribed",
  O: "API acknowledgement missing",
};

export function availabilityLabel(code: string | null): string {
  return code ? AVAILABILITY[code[0]] ?? code : "unknown";
}

/** "01/28/2027 Aftr Mkt" → { date: "2027-01-28", note: "after market" }. */
export function parseEarnings(raw: string | null): { date: string; note: string } | null {
  const m = raw?.match(/^(\d{2})\/(\d{2})\/(\d{4})\s*(.*)$/);
  if (!m) return null;
  const rest = m[4].trim();
  const note = /^aftr/i.test(rest) ? "after market" : /^bfr|^bef/i.test(rest) ? "before market" : rest.toLowerCase();
  return { date: `${m[3]}-${m[1]}-${m[2]}`, note };
}

export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000);
}

export const EARNINGS_WARNING_DAYS = 14;

/** The warning shown at the top of the checklist, or null. */
export function earningsWarning(nextEarnings: string | null, today: string, actBy: string | null): string | null {
  if (!nextEarnings) return null;
  const days = daysBetween(today, nextEarnings);
  if (days < 0) return null;
  const gap = "A gap at results can jump straight past a Stop Level.";
  if (days <= EARNINGS_WARNING_DAYS) return `Earnings ${days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`}. ${gap}`;
  if (actBy && nextEarnings <= actBy) return `Earnings fall before your act-by date (in ${days} days). ${gap}`;
  return null;
}

// --- Building the Evidence ---

const signedPct = (v: number) => pct(v, 1, true);
const isoDate = (d: Date) => d.toISOString().slice(0, 10);

function vsAverage(close: number, average: number | null, label: string): string {
  if (average === null) return `${label}: not enough history`;
  const d = close / average - 1;
  return `${d >= 0 ? "above" : "below"} ${label} (${signedPct(d)})`;
}

function trend(bars: Bar[]): string | null {
  if (bars.length === 0) return null;
  const closes = bars.map((b) => b.close);
  const close = closes[closes.length - 1];
  return [vsAverage(close, last(ema(closes, 50)), "EMA 50"), vsAverage(close, last(ema(closes, 200)), "EMA 200")].join(" · ");
}

const moverList = (ms: Mover[]) =>
  ms.length === 0 ? "none reported" : ms.map((m) => `${m.symbol}${m.changePct === null ? "" : ` ${signedPct(m.changePct)}`}`).join(", ");

export function buildEvidence(input: ChecklistInput): EvidenceVersion {
  const { instrument, now, quote, bars } = input;
  const at = now.toISOString();
  const items: EvidenceItem[] = [];
  const snapshotSource = (q: Quote | null) => `IBKR snapshot, ${availabilityLabel(q?.availability ?? null)}`;
  const barDate = bars.length > 0 ? bars[bars.length - 1].date : isoDate(now);
  const computed = "IBKR daily bars, computed by the app";

  // Upcoming results
  const earnings = instrument.type === "ETF" ? null : parseEarnings(quote?.nextEarnings ?? null);
  if (instrument.type === "ETF") {
    items.push({ step: "results", label: "Next earnings", value: "Not applicable to an ETF", source: "—", asOf: at });
  } else if (earnings) {
    const days = daysBetween(isoDate(now), earnings.date);
    const when = days < 0 ? `${-days} days ago` : days === 0 ? "today" : `in ${days} days`;
    items.push({
      step: "results",
      label: "Next earnings",
      value: `${new Date(`${earnings.date}T00:00:00Z`).toLocaleDateString("nl-BE", { timeZone: "UTC", day: "2-digit", month: "2-digit", year: "numeric" })}${earnings.note ? `, ${earnings.note}` : ""} · ${when}`,
      source: "IBKR snapshot (Wall Street Horizon)",
      asOf: at,
    });
  } else {
    items.push({ step: "results", label: "Next earnings", value: "Not available", source: "IB Gateway has no free earnings calendar (ADR 0005)", asOf: at });
  }

  // Market context
  for (const b of input.benchmarks) {
    const today = b.quote?.changePct;
    const parts = [today == null ? null : `${signedPct(today)} today`, trend(b.bars)].filter(Boolean);
    items.push({ step: "market", label: b.name, value: parts.length ? parts.join(" · ") : "No data", source: `${snapshotSource(b.quote)}; trend from daily bars`, asOf: at });
  }
  if (input.vix?.last != null) {
    const ch = input.vix.changePct;
    items.push({ step: "market", label: "VIX", value: `${num(input.vix.last)}${ch == null ? "" : ` (${signedPct(ch)} today)`}`, source: snapshotSource(input.vix), asOf: at });
  } else {
    items.push({ step: "market", label: "VIX", value: "No data", source: "IBKR snapshot", asOf: at });
  }
  if (input.movers) {
    items.push({ step: "market", label: `Top gainers, ${input.movers.label}`, value: moverList(input.movers.gainers), source: "IBKR scanner", asOf: at });
    items.push({ step: "market", label: `Top losers, ${input.movers.label}`, value: moverList(input.movers.losers), source: "IBKR scanner", asOf: at });
  } else {
    items.push({ step: "market", label: "Top movers", value: `The scanner doesn't cover ${instrument.exchange || "this exchange"}`, source: "IBKR scanner", asOf: at });
  }

  // Technicals
  const closes = bars.map((b) => b.close);
  const lastPrice = quote?.last ?? (closes.length ? closes[closes.length - 1] : null);
  const atrNow = last(atr(bars));
  if (lastPrice !== null) {
    const ch = quote?.changePct;
    items.push({
      step: "technicals",
      label: "Last price",
      value: `${num(lastPrice)} ${instrument.currency}${ch == null ? "" : ` (${signedPct(ch)} today)`}`,
      source: quote?.last != null ? snapshotSource(quote) : "IBKR daily bars (last close)",
      asOf: quote?.last != null ? at : barDate,
    });
  }
  if (bars.length === 0) {
    items.push({ step: "technicals", label: "Price history", value: "No daily bars returned", source: "IBKR history", asOf: at });
  } else {
    const close = closes[closes.length - 1];
    items.push({
      step: "technicals",
      label: "Moving averages",
      value: [20, 50, 200].map((p) => vsAverage(close, last(ema(closes, p)), `EMA ${p}`)).join(" · "),
      source: computed,
      asOf: barDate,
    });
    const r = last(rsi(closes));
    items.push({ step: "technicals", label: "RSI (14)", value: r === null ? "Not enough history" : num(r, 1), source: computed, asOf: barDate });
    items.push({
      step: "technicals",
      label: "ATR (14)",
      value: atrNow === null ? "Not enough history" : `${num(atrNow)} ${instrument.currency} (${pct(atrNow / close)} of the price)`,
      source: computed,
      asOf: barDate,
    });
    const rg = range(bars);
    if (rg) {
      items.push({
        step: "technicals",
        label: "52-week range",
        value: `${num(rg.low)} – ${num(rg.high)} · at ${pct(rg.position, 0)} of the range`,
        source: computed,
        asOf: barDate,
      });
    }
    const vr = volumeRatio(bars);
    items.push({
      step: "technicals",
      label: "Volume vs 20-day average",
      value: vr === null ? "Not enough history" : `${num(vr, 1)}× (last full day)`,
      source: computed,
      asOf: barDate,
    });
  }

  return { gatheredAt: at, items, facts: { last: lastPrice, atr: atrNow, nextEarnings: earnings?.date ?? null } };
}

/** The last year of closes with EMA 20/50/200, for the chart. Computed on all bars so the averages are warmed up. */
export function chartSeries(bars: Bar[], days = 252) {
  const closes = bars.map((b) => b.close);
  const lines = { close: closes, ema20: ema(closes, 20), ema50: ema(closes, 50), ema200: ema(closes, 200) };
  const from = Math.max(0, bars.length - days);
  const pick = (values: (number | null)[]) =>
    bars.slice(from).flatMap((b, i) => (values[from + i] === null ? [] : [{ date: b.date, value: values[from + i] as number }]));
  return [
    { name: "Close", points: pick(lines.close) },
    { name: "EMA 20", points: pick(lines.ema20) },
    { name: "EMA 50", points: pick(lines.ema50) },
    { name: "EMA 200", points: pick(lines.ema200) },
  ];
}
