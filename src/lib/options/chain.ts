import type { BackendOptionContract, BackendOptionQuote, MarketDataType } from "../backend/market";

/** The Option Chain view's pure parts: which strikes to ask for, and calls and puts side by side. */

/** Strikes shown per expiry. With a call and a put each this stays within one 50-contract snapshot call. */
export const CHAIN_STRIKES = 24;

export type ChainCell = { contract: BackendOptionContract; quote: BackendOptionQuote | null };
export type ChainRow = { strike: number; call: ChainCell | null; put: ChainCell | null };

/** The midpoint of bid and ask, or null without both (or with a crossed quote). */
export function mid(bid: number | null, ask: number | null): number | null {
  if (bid === null || ask === null || ask < bid) return null;
  return Math.round(((bid + ask) / 2) * 10_000) / 10_000;
}

/**
 * The `count` strikes nearest `price`, half below and half above where the list allows,
 * lowest first. With `step`, only strikes that are a multiple of it, so a wide Combo such as
 * an iron condor fits on one screen.
 */
export function strikesAround(strikes: number[], price: number, count: number, step: number | null = null): number[] {
  const usable = [...new Set(strikes)]
    .filter((s) => step === null || Math.abs(s / step - Math.round(s / step)) < 1e-9)
    .sort((a, b) => a - b);
  if (usable.length <= count) return usable;
  let first = usable.findIndex((s) => s >= price);
  if (first === -1) first = usable.length;
  let start = first - Math.floor(count / 2);
  start = Math.max(0, Math.min(start, usable.length - count));
  return usable.slice(start, start + count);
}

/** Calls and puts by strike, lowest first. A strike missing one side keeps the other. */
export function chainRows(contracts: BackendOptionContract[], quotes: BackendOptionQuote[]): ChainRow[] {
  const byConid = new Map(quotes.map((q) => [q.conId, q]));
  const rows = new Map<number, ChainRow>();
  for (const c of contracts) {
    const row = rows.get(c.strike) ?? { strike: c.strike, call: null, put: null };
    const cell = { contract: c, quote: byConid.get(c.conId) ?? null };
    if (c.right === "C") row.call = cell;
    else row.put = cell;
    rows.set(c.strike, row);
  }
  return [...rows.values()].sort((a, b) => a.strike - b.strike);
}

/** The data type most of the chain's quotes came as: the label the view shows. */
export function chainDataType(quotes: (BackendOptionQuote | null)[]): MarketDataType | null {
  const counts = new Map<MarketDataType, number>();
  for (const q of quotes) if (q?.dataType) counts.set(q.dataType, (counts.get(q.dataType) ?? 0) + 1);
  let best: MarketDataType | null = null;
  for (const [type, n] of counts) if (best === null || n > counts.get(best)!) best = type;
  return best;
}

/** How the view names each market data type. */
export function dataTypeLabel(type: MarketDataType | null): string {
  switch (type) {
    case "real-time":
      return "Real-time";
    case "delayed":
      return "Delayed (about 15 minutes)";
    case "frozen":
      return "Frozen (last prices before the close)";
    case "delayed-frozen":
      return "Delayed and frozen (the last delayed prices before the close)";
    default:
      return "No market data";
  }
}

/** Whole calendar days from `today` to `expiry`, both YYYY-MM-DD. */
export function daysToExpiry(expiry: string, today: string): number {
  return Math.round((Date.parse(`${expiry}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}
