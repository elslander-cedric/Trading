import "server-only";
import { gatewayGet } from "../ibkr/gateway";
import { historyToCloses, type Close, type RawHistory } from "./benchmark";

/**
 * Market indexes the Account is compared with: accumulating EUR-listed ETFs, so their
 * price already includes reinvested dividends. Contract ids verified on 2026-11-28.
 */
export const BENCHMARKS = [
  { name: "MSCI World (IWDA)", conid: 100292038 }, // iShares Core MSCI World, Euronext Amsterdam
  { name: "S&P 500 (SXR8)", conid: 75776072 }, // iShares Core S&P 500, Xetra
] as const;

export type BenchmarkHistory = { name: string; closes: Close[] };

const TTL_MS = 60 * 60 * 1000;
const store = globalThis as { __benchmarks?: { at: number; value: BenchmarkHistory[] } };

/** One year of daily closes per benchmark. Empty when unavailable; the chart then shows the Account alone. */
export async function loadBenchmarks(): Promise<BenchmarkHistory[]> {
  const hit = store.__benchmarks;
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  try {
    const value: BenchmarkHistory[] = [];
    // One at a time: IBKR limits concurrent history requests.
    for (const b of BENCHMARKS) {
      const raw = await gatewayGet<RawHistory>(`/iserver/marketdata/history?conid=${b.conid}&period=1y&bar=1d`);
      const closes = historyToCloses(raw);
      if (closes.length > 0) value.push({ name: b.name, closes });
    }
    store.__benchmarks = { at: Date.now(), value };
    return value;
  } catch (error) {
    console.warn("Benchmark history refresh failed:", error instanceof Error ? error.message : error);
    return hit?.value ?? [];
  }
}
