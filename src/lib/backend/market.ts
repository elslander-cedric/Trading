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
