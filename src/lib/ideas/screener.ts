import type { BackendScan, BackendScanRequest } from "../backend/market";
import { SCAN_MARKETS, type ScanMarket } from "./checklist";

/** Screener presets and the scanner request they make. Pure; the backend call is in scanner.ts. */

export const SCREENER_PRESETS = {
  gainers: { label: "Top % gainers", scanType: "TOP_PERC_GAIN" },
  losers: { label: "Top % losers", scanType: "TOP_PERC_LOSE" },
  high52: { label: "New 52-week highs", scanType: "HIGH_VS_52W_HL" },
  low52: { label: "New 52-week lows", scanType: "LOW_VS_52W_HL" },
  unusualVolume: { label: "Unusual volume", scanType: "HOT_BY_VOLUME" },
  mostActive: { label: "Most active", scanType: "MOST_ACTIVE" },
} as const;

export type ScreenerPreset = keyof typeof SCREENER_PRESETS;

export type ScreenerFilters = { minPrice: number | null; minAvgVolume: number | null };

export type ScanRequest = BackendScanRequest;

const SCAN_ROWS = 50;

export function scanRequest(scanType: string, market: ScanMarket, filters: ScreenerFilters = { minPrice: null, minAvgVolume: null }): ScanRequest {
  return {
    instrument: market.instrument,
    location: market.location,
    scanCode: scanType,
    priceAbove: filters.minPrice !== null && filters.minPrice > 0 ? filters.minPrice : null,
    avgVolumeAbove: filters.minAvgVolume !== null && filters.minAvgVolume > 0 ? filters.minAvgVolume : null,
    rows: SCAN_ROWS,
  };
}

export const isPreset = (v: unknown): v is ScreenerPreset => typeof v === "string" && v in SCREENER_PRESETS;
export const isMarket = (v: unknown): v is keyof typeof SCAN_MARKETS => typeof v === "string" && v in SCAN_MARKETS;

/** Conids of share listings in the scanner's order, without duplicates. */
export function scanConids(scan: BackendScan): number[] {
  return [...new Set(scan.rows.filter((r) => r.secType === "STK" && r.conId > 0).map((r) => r.conId))];
}
