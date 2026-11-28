// PROTOTYPE: fetches daily closes for benchmark ETFs through the gateway. Throwaway.
import "server-only";
import { gatewayGet } from "@/lib/ibkr/gateway";
import type { Close } from "./compute";

/** Accumulating EUR-listed ETFs, so the price already includes reinvested dividends. */
export const BENCHMARKS = [
  { name: "MSCI World (IWDA)", symbol: "IWDA", exchange: "AEB" },
  { name: "S&P 500 (SXR8)", symbol: "SXR8", exchange: "IBIS" },
];

type SearchHit = { conid: string | number; description?: string; symbol?: string };
type History = { data?: { t: number; c: number }[] };

const store = globalThis as { __benchCache?: { at: number; value: { name: string; closes: Close[] }[] } };

async function conidFor(symbol: string, exchange: string): Promise<string> {
  const hits = await gatewayGet<SearchHit[]>(`/iserver/secdef/search?symbol=${symbol}&secType=STK`);
  const hit = hits.find((h) => h.description?.includes(exchange)) ?? hits[0];
  if (!hit) throw new Error(`No contract found for ${symbol}`);
  return String(hit.conid);
}

export async function loadBenchmarks(): Promise<{ name: string; closes: Close[] }[]> {
  if (store.__benchCache && Date.now() - store.__benchCache.at < 60 * 60 * 1000) return store.__benchCache.value;
  const value = [];
  for (const b of BENCHMARKS) {
    const conid = await conidFor(b.symbol, b.exchange);
    const h = await gatewayGet<History>(`/iserver/marketdata/history?conid=${conid}&period=1y&bar=1d`);
    value.push({
      name: b.name,
      closes: (h.data ?? []).map((d) => ({ date: new Date(d.t).toISOString().slice(0, 10), close: d.c })),
    });
  }
  store.__benchCache = { at: Date.now(), value };
  return value;
}
