/**
 * The backend's market data replies (see backend MarketDataHandlers), as the Next.js
 * server receives them. Types only: the calls are in client.ts.
 */

/**
 * A listed contract. `stockType` is "ETF" for ETFs; "COMMON", "ADR", "REIT" and so on for Stocks.
 * `industry` and `category` are IBKR's classification ("Technology", "Semiconductors"); null when IBKR gives none,
 * as for ETFs and CFDs. `underConId` is the Underlying of an Option or CFD.
 */
export type BackendInstrument = {
  conId: number;
  symbol: string;
  name: string;
  /** "STK", "IND" and so on. */
  secType: string;
  /** The primary listing exchange, e.g. "NASDAQ", "AEB" or "IBIS2". */
  exchange: string;
  currency: string;
  stockType: string | null;
  industry: string | null;
  category: string | null;
  underConId: number | null;
  /** Null when IBKR doesn't share it. */
  isin: string | null;
};

export type MarketDataType = "real-time" | "frozen" | "delayed" | "delayed-frozen";

/** One snapshot. Prices are null when IBKR sent none; `close` is the previous day's close. */
export type BackendQuote = {
  conId: number;
  last: number | null;
  close: number | null;
  bid: number | null;
  ask: number | null;
  dataType: MarketDataType | null;
};

/** One daily bar; `date` is YYYY-MM-DD. */
export type BackendBar = { date: string; open: number; high: number; low: number; close: number; volume: number };

export type BackendScanRow = { rank: number; conId: number; symbol: string; secType: string; exchange: string; currency: string };

/** `precise` is false when IBKR warned that, without real-time data for the market, results are not exact. */
export type BackendScan = { rows: BackendScanRow[]; precise: boolean };

export type BackendScanRequest = {
  instrument: string;
  location: string;
  scanCode: string;
  priceAbove: number | null;
  avgVolumeAbove: number | null;
  rows: number;
};

// --- The Option Chain ---

/** One trading class, such as "SPY": expiries are YYYY-MM-DD, soonest first; strikes lowest first, across all expiries. */
export type BackendOptionClass = { tradingClass: string; multiplier: number; expirations: string[]; strikes: number[] };

/** What IBKR lists for an Underlying's Options. The Underlying's own trading class comes first. */
export type BackendOptionParameters = {
  underConId: number;
  symbol: string;
  currency: string;
  exchanges: string[];
  classes: BackendOptionClass[];
};

/** One listed Option, SMART-routed. */
export type BackendOptionContract = {
  conId: number;
  symbol: string;
  tradingClass: string;
  /** YYYY-MM-DD */
  expiry: string;
  strike: number;
  right: "C" | "P";
  multiplier: number;
  exchange: string;
  currency: string;
};

/** One Option's snapshot. `impliedVol` is a fraction (0.25 for 25%); the Greeks are IBKR's model values, per share. */
export type BackendOptionQuote = {
  conId: number;
  bid: number | null;
  ask: number | null;
  last: number | null;
  close: number | null;
  impliedVol: number | null;
  delta: number | null;
  gamma: number | null;
  vega: number | null;
  theta: number | null;
  underlyingPrice: number | null;
  dataType: MarketDataType | null;
};
