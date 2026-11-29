import { SCAN_MARKETS, type ScanMarket } from "./checklist";

/** Screener presets and the scanner request they make. Pure; the gateway call is in scanner.ts. */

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

export type ScanRequest = { instrument: string; type: string; location: string; filter: { code: string; value: number }[] };

export function scanRequest(scanType: string, market: ScanMarket, filters: ScreenerFilters = { minPrice: null, minAvgVolume: null }): ScanRequest {
  const filter: ScanRequest["filter"] = [];
  if (filters.minPrice !== null && filters.minPrice > 0) filter.push({ code: "priceAbove", value: filters.minPrice });
  if (filters.minAvgVolume !== null && filters.minAvgVolume > 0) filter.push({ code: "avgVolumeAbove", value: filters.minAvgVolume });
  return { instrument: market.instrument, type: scanType, location: market.location, filter };
}

export const isPreset = (v: unknown): v is ScreenerPreset => typeof v === "string" && v in SCREENER_PRESETS;
export const isMarket = (v: unknown): v is keyof typeof SCAN_MARKETS => typeof v === "string" && v in SCAN_MARKETS;

export type RawScanResult = { contracts?: { con_id?: number; conidex?: string; symbol?: string; sec_type?: string }[] };

/** Conids of share listings in the scanner's order. */
export function scanConids(raw: RawScanResult): number[] {
  return (raw.contracts ?? [])
    .filter((c) => !c.sec_type || c.sec_type === "STK")
    .map((c) => Number(c.con_id ?? c.conidex))
    .filter((c) => Number.isInteger(c) && c > 0);
}
