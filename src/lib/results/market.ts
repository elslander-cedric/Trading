import { daysBetween, HORIZON_DAYS, isIsoDate, type CalendarRow, type ResultsSession } from "./results";

/** The US results calendar, one week (Monday to Friday) at a time, as pure functions. */

export type MarketRow = { symbol: string; name: string | null; session: ResultsSession | null; period: string | null; published: boolean; /** False when no analyst estimate is known, as for most very small companies. */ hasEstimate: boolean };

export function addDays(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** The Monday of the week to start with: this week's, or next week's on a weekend. */
export function firstWeek(today: string): string {
  const day = new Date(`${today}T00:00:00Z`).getUTCDay(); // 0 is Sunday
  return addDays(today, day === 0 ? 1 : day === 6 ? 2 : 1 - day);
}

export const lastWeek = (today: string) => firstWeek(addDays(today, HORIZON_DAYS - 7));
export const weekdays = (monday: string) => [0, 1, 2, 3, 4].map((n) => addDays(monday, n));

export function isWeek(value: unknown, today: string): value is string {
  return isIsoDate(value) && value >= firstWeek(today) && value <= lastWeek(today) && daysBetween(firstWeek(today), value) % 7 === 0;
}

/** Finnhub's symbol list as ticker → company name. */
export function parseSymbolNames(json: unknown): Map<string, string> {
  if (!Array.isArray(json)) throw new Error("Finnhub sent an answer the app can't read.");
  return new Map(
    (json as Record<string, unknown>[]).flatMap((r) =>
      typeof r?.symbol === "string" && typeof r.description === "string" && r.description.trim() ? [[r.symbol, r.description.trim()] as const] : [],
    ),
  );
}

/** One day's companies, largest expected revenue first, then those without an estimate by ticker. */
export function marketDay(rows: CalendarRow[], date: string, names: Map<string, string>): MarketRow[] {
  const unique = new Map(rows.filter((r) => r.date === date).map((r) => [r.symbol, r]));
  return [...unique.values()]
    .sort((a, b) => (b.revenueEstimate ?? -1) - (a.revenueEstimate ?? -1) || a.symbol.localeCompare(b.symbol))
    .map((r) => ({ symbol: r.symbol, name: names.get(r.symbol) ?? null, session: r.session, period: r.period, published: r.published, hasEstimate: r.revenueEstimate !== null }));
}

/** A search shows every match; without one, companies with no estimate are left out unless asked for. */
export function filterDay(rows: MarketRow[], query: string, showAll: boolean): MarketRow[] {
  const q = query.trim().toLowerCase();
  if (q) return rows.filter((r) => r.symbol.toLowerCase().startsWith(q) || (r.name?.toLowerCase().includes(q) ?? false));
  return showAll ? rows : rows.filter((r) => r.hasEstimate);
}
