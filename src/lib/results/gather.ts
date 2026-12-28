import "server-only";
import { finnhubSymbol } from "../ideas/finnhub";
import { finnhubRequest } from "../ideas/finnhub-request";
import type { IdeaInstrument } from "../ideas/model";
import { HORIZON_DAYS, nextFromCalendar, parseFinnhubCalendar, resolveResults, type ProviderOutcome, type ResultsOutcome } from "./results";
import { enteredDate } from "./store";

/** The next Results Date of one Stock: the user's own, or Finnhub's free earnings calendar (ADR 0004). */

type Listing = Pick<IdeaInstrument, "conid" | "symbol" | "exchange">;

// Dates move by days, not minutes, and the page refreshes every 15 seconds. Kept in memory only.
const TTL_MS = 12 * 60 * 60 * 1000;
const ERROR_TTL_MS = 5 * 60 * 1000;
const cache = ((globalThis as { __finnhubResults?: Map<string, { until: number; outcome: Promise<ProviderOutcome> }> }).__finnhubResults ??= new Map());

async function ask(symbol: string, isUsListing: boolean, now: Date): Promise<ProviderOutcome> {
  const today = now.toISOString().slice(0, 10);
  const to = new Date(now.getTime() + HORIZON_DAYS * 86_400_000).toISOString().slice(0, 10);
  const answer = await finnhubRequest("calendar/earnings", { from: today, to, symbol }, parseFinnhubCalendar);
  if (answer.state !== "ok") return answer;
  const next = nextFromCalendar(answer.value, symbol, today);
  if (!next) return { state: "ok", result: null };
  return {
    state: "ok",
    result: {
      date: next.date,
      session: isUsListing ? next.session : null, // before or after the US session says nothing about a European one
      period: next.period,
      status: "expected",
      source: `Finnhub earnings calendar for ${symbol}`,
      checkedAt: now.toISOString(),
      url: null,
    },
  };
}

async function finnhubResults(listing: Listing, now: Date): Promise<ProviderOutcome> {
  const symbol = finnhubSymbol(listing);
  if (!symbol) return { state: "notCovered" };
  if (!process.env.FINNHUB_API_KEY?.trim()) return { state: "noKey" };
  const isUsListing = finnhubSymbol({ ...listing, conid: 0 }) !== null;
  const id = `${symbol}|${isUsListing}`;
  const hit = cache.get(id);
  if (hit && now.getTime() < hit.until) return hit.outcome;
  const entry = { until: now.getTime() + TTL_MS, outcome: ask(symbol, isUsListing, now) };
  cache.set(id, entry);
  const outcome = await entry.outcome;
  if (outcome.state === "error") entry.until = now.getTime() + ERROR_TTL_MS;
  return outcome;
}

export async function resultsFor(listing: Listing, now = new Date()): Promise<ResultsOutcome> {
  const [entered, provider] = await Promise.all([
    enteredDate(listing.conid).catch((error) => {
      console.warn("Entered Results Date can't be read:", error instanceof Error ? error.message : error);
      return null;
    }),
    finnhubResults(listing, now),
  ]);
  return resolveResults(entered, provider, now.toISOString().slice(0, 10));
}
