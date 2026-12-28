/**
 * Results Dates (GLOSSARY.md), as pure functions: when a company next publishes its results.
 * A date the user entered from the company's own calendar beats a provider's, which is only
 * expected: Finnhub doesn't say which dates the company has confirmed.
 */

export type ResultsSession = "before" | "during" | "after";

export type ResultsDate = {
  /** YYYY-MM-DD */
  date: string;
  /** Before, during or after market hours, when known. */
  session: ResultsSession | null;
  /** The company's own fiscal period, e.g. "Q1 2027". */
  period: string | null;
  status: "entered" | "expected";
  /** Starts with the provider's name, so its data can be found and deleted (ADR 0004). */
  source: string;
  /** When the provider was asked, or when the user entered the date. */
  checkedAt: string;
  /** The company's calendar, if the user gave a link. */
  url: string | null;
};

/** The date to use, a second source's when it differs, and, without any date, why. */
export type ResultsOutcome = { known: ResultsDate | null; other: ResultsDate | null; reason: string | null };

export type ProviderOutcome =
  | { state: "ok"; result: ResultsDate | null }
  | { state: "error"; message: string }
  | { state: "noKey" }
  | { state: "notCovered" };

/** How far ahead Finnhub is asked: a full quarter, with room for a late one. */
export const HORIZON_DAYS = 120;

export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000);
}

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const t = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === value; // refuses 30 February
}

const FINNHUB_SESSION: Record<string, ResultsSession> = { bmo: "before", dmh: "during", amc: "after" };

export type CalendarRow = { symbol: string; date: string; session: ResultsSession | null; period: string | null; published: boolean; /** Finnhub gives no currency, so only good for a rough order by size. */ revenueEstimate: number | null };

/** Reads Finnhub's /calendar/earnings answer. Rows without a symbol or a real date are skipped. */
export function parseFinnhubCalendar(json: unknown): CalendarRow[] {
  const rows = (json as { earningsCalendar?: unknown } | null)?.earningsCalendar;
  if (!Array.isArray(rows)) throw new Error("Finnhub sent an answer the app can't read.");
  return (rows as Record<string, unknown>[]).flatMap((r) => {
    if (typeof r?.symbol !== "string" || !isIsoDate(r.date)) return [];
    const period = Number.isInteger(r.quarter) && Number.isInteger(r.year) ? `Q${r.quarter} ${r.year}` : null;
    return [
      {
        symbol: r.symbol,
        date: r.date,
        session: FINNHUB_SESSION[String(r.hour)] ?? null,
        period,
        published: typeof r.epsActual === "number",
        revenueEstimate: typeof r.revenueEstimate === "number" && r.revenueEstimate > 0 ? r.revenueEstimate : null,
      },
    ];
  });
}

/** The first date from today on whose results aren't out yet. */
export function nextFromCalendar(rows: CalendarRow[], symbol: string, today: string): CalendarRow | null {
  return rows.filter((r) => r.symbol === symbol && r.date >= today && !r.published).sort((a, b) => a.date.localeCompare(b.date))[0] ?? null;
}

/** Entered wins while it lies ahead; once it has passed, the provider's next date takes over. */
export function resolveResults(entered: ResultsDate | null, provider: ProviderOutcome, today: string): ResultsOutcome {
  const current = entered && entered.date >= today ? entered : null;
  const expected = provider.state === "ok" && provider.result && provider.result.date >= today ? provider.result : null;
  if (current) return { known: current, other: expected && expected.date !== current.date ? expected : null, reason: null };
  if (expected) return { known: expected, other: null, reason: null };
  const reason =
    provider.state === "noKey"
      ? "Finnhub is not set up (docs/finnhub-setup.md)"
      : provider.state === "notCovered"
        ? "Finnhub is used for US listings only"
        : provider.state === "error"
          ? provider.message
          : `Finnhub lists no date in the next ${HORIZON_DAYS} days`;
  return { known: null, other: null, reason: entered ? `The date you entered has passed. ${reason}` : reason };
}

export const formatResultsDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("nl-BE", { timeZone: "UTC", day: "2-digit", month: "2-digit", year: "numeric" });

export const SESSION_LABEL: Record<ResultsSession, string> = { before: "before market", during: "during market hours", after: "after market" };

export function inDays(date: string, today: string): string {
  const days = daysBetween(today, date);
  return days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;
}

/** "Expected around 28/01/2027, after market · in 60 days · Q1 2027" */
export function resultsWhen(r: ResultsDate, today: string): string {
  const date = `${r.status === "expected" ? "Expected around " : ""}${formatResultsDate(r.date)}${r.session ? `, ${SESSION_LABEL[r.session]}` : ""}`;
  return [date, inDays(r.date, today), r.period].filter(Boolean).join(" · ");
}

// --- The list ---

export type ResultsReason = "Position" | "Option" | "CFD" | "Trade Idea";

export type Interest = { conid: number; symbol: string; name: string; exchange: string; type: "Stock" | "ETF"; reason: ResultsReason };

export type Company = Omit<Interest, "reason" | "type"> & { reasons: ResultsReason[] };

/** One entry per Stock with every reason it is listed. ETFs publish no results and are only counted. */
export function mergeInterests(interests: Interest[]): { companies: Company[]; etfs: number } {
  const companies = new Map<number, Company>();
  const etfs = new Set<number>();
  for (const { reason, type, ...instrument } of interests) {
    if (type === "ETF") {
      etfs.add(instrument.conid);
      continue;
    }
    const known = companies.get(instrument.conid);
    if (!known) companies.set(instrument.conid, { ...instrument, reasons: [reason] });
    else if (!known.reasons.includes(reason)) known.reasons.push(reason);
  }
  return { companies: [...companies.values()], etfs: etfs.size };
}

export type ResultsRow = Company & ResultsOutcome;

/** Soonest first; companies without a date last, by symbol. */
export function sortRows(rows: ResultsRow[]): ResultsRow[] {
  return [...rows].sort((a, b) => (a.known?.date ?? "9999").localeCompare(b.known?.date ?? "9999") || a.symbol.localeCompare(b.symbol));
}

// --- What the user enters ---

export type EnteredFields = { date: string; session: ResultsSession | null; url: string | null };

/** Checks the form's fields. A message says what to correct. */
export function parseEntered(input: unknown, today: string): { ok: true; fields: EnteredFields } | { ok: false; message: string } {
  const f = (input ?? {}) as Record<string, unknown>;
  if (!isIsoDate(f.date)) return { ok: false, message: "Enter a valid date." };
  if (f.date < today) return { ok: false, message: "That date has passed." };
  if (daysBetween(today, f.date) > 730) return { ok: false, message: "That date is more than two years away." };
  const session = f.session === "before" || f.session === "during" || f.session === "after" ? f.session : null;
  const link = typeof f.url === "string" ? f.url.trim() : "";
  if (link && (link.length > 2000 || !URL.canParse(link) || !["https:", "http:"].includes(new URL(link).protocol))) {
    return { ok: false, message: "The link must be a web address starting with https://." };
  }
  return { ok: true, fields: { date: f.date, session, url: link || null } };
}
