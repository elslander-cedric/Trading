import "server-only";
import { COMPANY_DAYS, finnhubEvidence, finnhubSymbol, parseFinnhub, type FinnhubHeadline, type FinnhubOutcome } from "./finnhub";
import { finnhubRequest } from "./finnhub-request";
import type { EvidenceItem, IdeaInstrument } from "./model";

/** Fetches Finnhub's free headlines (ADR 0004). Never throws: a failure becomes an Evidence item. */

const TTL_MS = 15 * 60 * 1000;
const cache = ((globalThis as { __finnhubNews?: Map<string, { at: number; headlines: FinnhubHeadline[] }> }).__finnhubNews ??= new Map());

async function headlines(path: string, params: Record<string, string>): Promise<FinnhubOutcome> {
  if (!process.env.FINNHUB_API_KEY?.trim()) return { state: "noKey" };
  const id = `${path}?${new URLSearchParams(params)}`;
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < TTL_MS) return { state: "ok", headlines: hit.headlines };
  const answer = await finnhubRequest(path, params, parseFinnhub);
  if (answer.state !== "ok") return answer;
  cache.set(id, { at: Date.now(), headlines: answer.value });
  return { state: "ok", headlines: answer.value };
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
