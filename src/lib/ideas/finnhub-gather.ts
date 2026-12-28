import "server-only";
import { COMPANY_DAYS, finnhubEvidence, finnhubSymbol, parseFinnhub, type FinnhubHeadline, type FinnhubOutcome } from "./finnhub";
import type { EvidenceItem, IdeaInstrument } from "./model";

/** Fetches Finnhub's free headlines (ADR 0004). Never throws: a failure becomes an Evidence item. */

const BASE = "https://finnhub.io/api/v1";
const TTL_MS = 15 * 60 * 1000;
const cache = ((globalThis as { __finnhubNews?: Map<string, { at: number; headlines: FinnhubHeadline[] }> }).__finnhubNews ??= new Map());

async function headlines(path: string, params: Record<string, string>): Promise<FinnhubOutcome> {
  const key = process.env.FINNHUB_API_KEY?.trim();
  if (!key) return { state: "noKey" };
  const url = `${BASE}/${path}?${new URLSearchParams(params)}`;
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < TTL_MS) return { state: "ok", headlines: hit.headlines };
  try {
    // The key goes in a header, so it can't end up in a logged URL.
    const response = await fetch(url, { headers: { "X-Finnhub-Token": key }, cache: "no-store", signal: AbortSignal.timeout(10_000) });
    if (response.status === 401) return { state: "error", message: "Finnhub refused the API key" };
    if (response.status === 403) return { state: "error", message: "Finnhub's free plan doesn't cover this" };
    if (response.status === 429) return { state: "error", message: "Finnhub's request limit is reached, try again in a minute" };
    if (!response.ok) return { state: "error", message: `Finnhub returned HTTP ${response.status}` };
    const parsed = parseFinnhub(await response.json());
    cache.set(url, { at: Date.now(), headlines: parsed });
    return { state: "ok", headlines: parsed };
  } catch {
    return { state: "error", message: "Finnhub could not be reached or sent an unreadable answer" };
  }
}

export async function gatherFinnhubEvidence(instrument: IdeaInstrument, now = new Date()): Promise<EvidenceItem[]> {
  const symbol = finnhubSymbol(instrument);
  const day = (t: number) => new Date(t).toISOString().slice(0, 10);
  const [market, company] = await Promise.all([
    headlines("news", { category: "general" }),
    symbol ? headlines("company-news", { symbol, from: day(now.getTime() - COMPANY_DAYS * 86_400_000), to: day(now.getTime()) }) : null,
  ]);
  return finnhubEvidence({ now, market, company: symbol && company ? { symbol, outcome: company } : null });
}
