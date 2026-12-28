import "server-only";
import { finnhubRequest, type FinnhubAnswer } from "../ideas/finnhub-request";
import { addDays, marketDay, parseSymbolNames, weekdays, type MarketRow } from "./market";
import { HORIZON_DAYS, nextFromCalendar, parseFinnhubCalendar, type CalendarRow } from "./results";

/** The US results calendar from Finnhub (ADR 0004). Kept in memory only, and asked for only when the Results tab is opened. */

export type UsDay = { date: string } & ({ state: "ok"; rows: MarketRow[] } | { state: "error"; message: string; limited?: true });
export type UsWeek = { state: "ok"; days: UsDay[]; hasNames: boolean } | { state: "noKey" } | { state: "error"; message: string };
export type FindResult = { state: "found"; symbol: string; date: string } | { state: "none"; symbol: string } | { state: "noKey" } | { state: "error"; message: string };

const HOUR = 60 * 60 * 1000;
const ERROR_TTL_MS = 60 * 1000;
type Entry = { until: number; answer: Promise<FinnhubAnswer<unknown>> };
const cache = ((globalThis as { __finnhubMarket?: Map<string, Entry> }).__finnhubMarket ??= new Map<string, Entry>());

/** One request per key at a time; answers are kept, failures only briefly. */
async function cached<T>(id: string, ttl: number, ask: () => Promise<FinnhubAnswer<T>>): Promise<FinnhubAnswer<T>> {
  const now = Date.now();
  const hit = cache.get(id);
  if (hit && now < hit.until) return hit.answer as Promise<FinnhubAnswer<T>>;
  for (const [key, entry] of cache) if (now >= entry.until) cache.delete(key);
  const entry: Entry = { until: now + ttl, answer: ask() };
  cache.set(id, entry);
  const answer = (await entry.answer) as FinnhubAnswer<T>;
  if (answer.state !== "ok") entry.until = Date.now() + ERROR_TTL_MS;
  return answer;
}

// One day per request: a busy week in one answer could be cut short without saying so.
const calendarDay = (date: string) =>
  cached<CalendarRow[]>(`day|${date}`, 6 * HOUR, () => finnhubRequest("calendar/earnings", { from: date, to: date }, parseFinnhubCalendar));

// The list covers every US symbol, so it is large and gets more time.
const names = () => cached("names", 24 * HOUR, () => finnhubRequest("stock/symbol", { exchange: "US" }, parseSymbolNames, 30_000));

const hasKey = () => Boolean(process.env.FINNHUB_API_KEY?.trim());

export const loadUsWeek = (monday: string) => loadUsDays(weekdays(monday));

export async function loadUsDays(dates: string[]): Promise<UsWeek> {
  if (!hasKey()) return { state: "noKey" };
  const [symbols, ...answers] = await Promise.all([names(), ...dates.map(calendarDay)]);
  const byTicker = symbols.state === "ok" ? symbols.value : new Map<string, string>();
  const days = answers.map((a, i): UsDay => {
    const date = dates[i];
    if (a.state === "ok") return { date, state: "ok", rows: marketDay(a.value, date, byTicker) };
    return { date, state: "error", message: a.state === "error" ? a.message : "Finnhub is not set up", ...(a.state === "error" && a.limited ? { limited: true } : {}) };
  });
  return { state: "ok", days, hasNames: symbols.state === "ok" };
}

export async function findUsResults(symbol: string, now = new Date()): Promise<FindResult> {
  if (!hasKey()) return { state: "noKey" };
  const today = now.toISOString().slice(0, 10);
  const answer = await cached(`find|${symbol}|${today}`, 6 * HOUR, () =>
    finnhubRequest("calendar/earnings", { from: today, to: addDays(today, HORIZON_DAYS), symbol }, parseFinnhubCalendar),
  );
  if (answer.state !== "ok") return answer;
  const next = nextFromCalendar(answer.value, symbol, today);
  return next ? { state: "found", symbol, date: next.date } : { state: "none", symbol };
}
