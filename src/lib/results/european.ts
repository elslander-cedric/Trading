import type { IdeaInstrument } from "../ideas/model";
import { daysBetween, isIsoDate, type ProviderOutcome, type ResultsSession } from "./results";

/**
 * European Results Dates from Global Earnings API's free plan (ADR 0004), as pure functions.
 * Its `confirmed` flag and period labels proved wrong in a trial (docs/research/earnings-calendar-sources.md),
 * so neither is kept and every date is only expected.
 */

export const PROVIDER = "Global Earnings API";
export const DAILY_LIMIT = 10;
export const REFRESH_DAYS = 7;

/** IBKR's listing exchange → the provider's ticker suffix. */
const SUFFIX: Record<string, string> = { "ENEXT.BE": "BR", AEB: "AS", SBF: "PA", IBIS: "XETRA", IBIS2: "XETRA" };

export type Listing = Pick<IdeaInstrument, "conid" | "symbol" | "exchange" | "name">;

export function europeanSymbol(listing: Pick<Listing, "symbol" | "exchange">): string | null {
  const suffix = SUFFIX[listing.exchange];
  return suffix && /^[A-Z0-9]+$/.test(listing.symbol) ? `${listing.symbol}.${suffix}` : null;
}

/** The last answer for one ticker. `name` is null when the provider doesn't cover it; `date` when it lists none. */
export type Lookup = { checkedAt: string; name: string | null; date: string | null; session: ResultsSession | null };

export type Lookups = {
  schemaVersion: 1;
  /** Lookups used on one UTC day; the provider counts one per ticker. */
  usage: { day: string; used: number };
  symbols: Record<string, Lookup>;
};

export const emptyLookups = (): Lookups => ({ schemaVersion: 1, usage: { day: "", used: 0 }, symbols: {} });

export const usedOn = (lookups: Lookups, today: string) => (lookups.usage.day === today ? lookups.usage.used : 0);

/** Never looked up, a week old, or its date has passed since it was last looked up. */
function isDue(lookup: Lookup | undefined, today: string): boolean {
  if (!lookup) return true;
  const checked = lookup.checkedAt.slice(0, 10);
  if (lookup.date !== null && lookup.date < today && checked < today) return true;
  return daysBetween(checked, today) >= REFRESH_DAYS;
}

/** The tickers to ask for now, within what is left of today's limit: new ones first, then the oldest. */
export function dueSymbols(lookups: Lookups, symbols: string[], today: string): string[] {
  const age = (s: string) => lookups.symbols[s]?.checkedAt ?? "";
  return [...new Set(symbols)]
    .filter((s) => isDue(lookups.symbols[s], today))
    .sort((a, b) => age(a).localeCompare(age(b)))
    .slice(0, Math.max(0, DAILY_LIMIT - usedOn(lookups, today)));
}

export type Answer = { found: Map<string, Omit<Lookup, "checkedAt">>; notFound: string[]; used: number | null };

/** Reads a /v1/earnings answer. Throws when it isn't one. */
export function parseAnswer(json: unknown): Answer {
  const j = json as { data?: unknown; not_found?: unknown; usage?: { daily_used?: unknown } } | null;
  if (!Array.isArray(j?.data)) throw new Error("unreadable answer");
  const found: Answer["found"] = new Map();
  for (const r of j.data as Record<string, unknown>[]) {
    if (typeof r?.symbol !== "string" || typeof r.name !== "string" || !isIsoDate(r.report_date)) continue;
    const known = found.get(r.symbol);
    if (known?.date && known.date <= r.report_date) continue;
    // Any other code, such as DMT, is left out: its meaning isn't documented.
    const session = r.announce_time === "BMO" ? "before" : r.announce_time === "AMC" ? "after" : null;
    found.set(r.symbol, { name: r.name, date: r.report_date, session });
  }
  const used = j.usage?.daily_used;
  return {
    found,
    notFound: Array.isArray(j.not_found) ? j.not_found.filter((s): s is string => typeof s === "string") : [],
    used: typeof used === "number" ? used : null,
  };
}

/** The lookups with an answer for `asked` added. A ticker that is covered but has no date yet is told apart from one that isn't. */
export function withAnswer(lookups: Lookups, asked: string[], answer: Answer, now: Date): Lookups {
  const today = now.toISOString().slice(0, 10);
  const symbols = { ...lookups.symbols };
  for (const s of asked) {
    const none = { name: answer.notFound.includes(s) ? null : "", date: null, session: null };
    symbols[s] = { checkedAt: now.toISOString(), ...(answer.found.get(s) ?? none) };
  }
  return { ...lookups, symbols, usage: { day: today, used: answer.used ?? usedOn(lookups, today) + asked.length } };
}

const LEGAL = new Set(["NV", "SA", "SE", "AG", "KG", "KGAA", "CO", "PLC", "SCA", "ASA", "INC", "THE", "DE", "GROUP", "GROEP", "GROUPE", "GRUPPE", "HOLDING", "HOLDINGS", "INTERNATIONAL"]);

function words(name: string): string[] {
  const plain = name.normalize("NFD").replace(/\p{M}/gu, "").replaceAll(".", "").toUpperCase();
  return plain.split(/[^A-Z0-9]+/).filter((w) => w.length > 1 && !LEGAL.has(w));
}

/** Whether two spellings can be the same company: a shared word besides the legal form. Tickers can differ between IBKR and the provider. */
export function sameCompany(a: string, b: string): boolean {
  const other = new Set(words(b));
  return words(a).some((w) => other.has(w));
}

/** What a lookup says about a listing. */
export function europeanOutcome(listing: Listing, symbol: string, lookup: Lookup, today: string): ProviderOutcome {
  if (lookup.name === null) return { state: "none", reason: `${PROVIDER} doesn't cover ${symbol}` };
  if (lookup.date === null || lookup.date < today) return { state: "none", reason: `${PROVIDER} lists no upcoming date for ${symbol}` };
  if (!sameCompany(listing.name, lookup.name)) return { state: "none", reason: `${PROVIDER} has another name for ${symbol}, ${lookup.name}, so its date is not used` };
  return {
    state: "ok",
    result: { date: lookup.date, session: lookup.session, period: null, status: "expected", source: `${PROVIDER} for ${symbol}`, checkedAt: lookup.checkedAt, url: null },
  };
}
