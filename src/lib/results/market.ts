import { daysBetween, HORIZON_DAYS, isIsoDate, type CalendarRow, type ResultsSession } from "./results";

/** The US results calendar, by week or by month and always Monday to Friday, as pure functions. */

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

// --- By month (YYYY-MM) ---

/** The last day the calendar knows about. */
export const lastDay = (today: string) => addDays(today, HORIZON_DAYS);

/** Today, or next Monday on a weekend: the day the month view starts on. */
export function startDay(today: string): string {
  const monday = firstWeek(today);
  return monday > today ? monday : today;
}

export const monthOf = (iso: string) => iso.slice(0, 7);

export function addMonths(month: string, months: number): string {
  const [year, m] = month.split("-").map(Number);
  return new Date(Date.UTC(year, m - 1 + months, 1)).toISOString().slice(0, 7);
}

/** The Mondays of the weeks with at least one weekday in the month. The first can lie in the month before. */
export function monthWeeks(month: string): string[] {
  const weeks: string[] = [];
  for (let monday = firstWeek(`${month}-01`); monthOf(monday) <= month; monday = addDays(monday, 7)) weeks.push(monday);
  return weeks;
}

/** The order to load a month's weeks in: from the week of `today` on, then the weeks already gone. */
export function loadOrder(month: string, today: string): string[] {
  const current = firstWeek(today);
  const weeks = monthWeeks(month).filter((w) => monthWeekDays(month, w, today).length > 0);
  return [...weeks.filter((w) => w >= current), ...weeks.filter((w) => w < current)];
}

/** The days of one week to ask for: in the month, and no later than the last day known. */
export const monthWeekDays = (month: string, monday: string, today: string) => weekdays(monday).filter((d) => monthOf(d) === month && d <= lastDay(today));

export function isMonth(value: unknown, today: string): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}$/.test(value) && isIsoDate(`${value}-01`) && value >= monthOf(startDay(today)) && value <= monthOf(lastDay(today));
}

/** One day in the month view: the user's own Stocks first and always shown, the rest as in the week view. */
export function ownFirst(rows: MarketRow[], query: string, showAll: boolean, own: ReadonlySet<string>): MarketRow[] {
  const shown = new Set(filterDay(rows, query, showAll));
  const mine = query.trim() ? rows.filter((r) => own.has(r.symbol) && shown.has(r)) : rows.filter((r) => own.has(r.symbol));
  return [...mine, ...rows.filter((r) => shown.has(r) && !own.has(r.symbol))];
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
