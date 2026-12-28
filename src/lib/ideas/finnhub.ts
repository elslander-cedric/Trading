import type { EvidenceItem, IdeaInstrument } from "./model";
import { usNewsListing } from "./news";

/**
 * Finnhub's free headlines as Evidence (ADR 0004), as pure functions: company news in the
 * News step, general market news in Market context. Title, publisher, time and link only;
 * Finnhub's summaries and images are dropped. Every source starts with "Finnhub", so its
 * headlines can be found and deleted when the Finnhub account ends, as its terms ask.
 */

export type FinnhubHeadline = { time: string; headline: string; publisher: string; url: string | null };

/** What one Finnhub request produced. "noKey" is no FINNHUB_API_KEY in .env.local. */
export type FinnhubOutcome = { state: "ok"; headlines: FinnhubHeadline[] } | { state: "error"; message: string } | { state: "noKey" };

export const COMPANY_DAYS = 7;
export const COMPANY_SHOWN_MAX = 10;
export const MARKET_HOURS = 24;
export const MARKET_SHOWN_MAX = 5;

const US_EXCHANGES = new Set(["NASDAQ", "NYSE", "ARCA", "AMEX", "BATS", "IEX"]);

/** The US ticker to ask Finnhub for, or null when the Instrument has no US listing: its free company news is North American only. */
export function finnhubSymbol(instrument: Pick<IdeaInstrument, "conid" | "symbol" | "exchange">): string | null {
  const symbol = usNewsListing(instrument.conid)?.symbol ?? (US_EXCHANGES.has(instrument.exchange) ? instrument.symbol : null);
  return symbol?.replace(" ", ".") ?? null; // IBKR writes share classes as "BRK B", Finnhub as "BRK.B"
}

/** Reads a Finnhub news answer, newest first. Rows without a headline or time are skipped, repeated headlines dropped. */
export function parseFinnhub(json: unknown): FinnhubHeadline[] {
  if (!Array.isArray(json)) throw new Error("Finnhub sent an answer the app can't read.");
  const seen = new Set<string>();
  const out: FinnhubHeadline[] = [];
  for (const row of json as Record<string, unknown>[]) {
    const headline = typeof row?.headline === "string" ? row.headline.trim() : "";
    const seconds = row?.datetime;
    if (!headline || typeof seconds !== "number" || !(seconds > 0) || seconds > 1e11 || seen.has(headline)) continue;
    seen.add(headline);
    const publisher = typeof row.source === "string" && row.source.trim() ? row.source.trim() : "publisher not given";
    out.push({ time: new Date(seconds * 1000).toISOString(), headline, publisher, url: webLink(row.url) });
  }
  return out.sort((a, b) => b.time.localeCompare(a.time));
}

/** Links come from outside, so only plain web addresses are kept. */
function webLink(value: unknown): string | null {
  if (typeof value !== "string" || !URL.canParse(value)) return null;
  return ["https:", "http:"].includes(new URL(value).protocol) ? value : null;
}

export type FinnhubEvidenceInput = {
  now: Date;
  /** Null when the Instrument has no US listing; the step then has no Finnhub item. */
  company: { symbol: string; outcome: FinnhubOutcome } | null;
  market: FinnhubOutcome;
  timeZone?: string;
};

export function finnhubEvidence({ now, company, market, timeZone }: FinnhubEvidenceInput): EvidenceItem[] {
  const items: EvidenceItem[] = [];
  const add = (step: "news" | "market", label: string, source: string, outcome: FinnhubOutcome, hours: number, max: number) => {
    const single = (value: string) => items.push({ step, label, value, source, asOf: now.toISOString() });
    if (outcome.state === "noKey") return single("Not set up: add FINNHUB_API_KEY to .env.local (docs/finnhub-setup.md)");
    if (outcome.state === "error") return single(`Not available: ${outcome.message}`);
    const recent = outcome.headlines.filter((h) => Date.parse(h.time) >= now.getTime() - hours * 3_600_000);
    if (recent.length === 0) return single("None reported");
    for (const h of recent.slice(0, max)) {
      const when = new Date(h.time).toLocaleString("nl-BE", { timeZone, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
      items.push({ step, label: when, value: h.headline, source: `${source}, ${h.publisher}`, asOf: h.time, ...(h.url ? { url: h.url } : {}) });
    }
    if (recent.length > max) items.push({ step, label: `More, ${label}`, value: `${recent.length - max} more not shown`, source, asOf: now.toISOString() });
  };
  add("market", `Market headlines, last ${MARKET_HOURS} hours`, "Finnhub market news", market, MARKET_HOURS, MARKET_SHOWN_MAX);
  if (company) add("news", `Company headlines, last ${COMPANY_DAYS} days`, `Finnhub company news for ${company.symbol}`, company.outcome, COMPANY_DAYS * 24, COMPANY_SHOWN_MAX);
  return items;
}
