import type { NewsHeadline, NewsHeadlines, NewsProvider } from "../backend/client";
import type { EvidenceItem } from "./model";

/**
 * The Research Checklist's News and Analyst Views steps, as pure functions: IBKR
 * headlines in, Evidence out. Headlines only, each with its provider and time. No
 * article bodies, no sentiment, no score and no verdict.
 */

export type NewsStep = "news" | "analysts";

export type NewsCheck = { step: NewsStep; days: number; providers: string[]; what: string };

/** IBKR's free providers (ADR 0004): Briefing.com columns, Dow Jones newsletters and Briefing.com Analyst Actions. */
export const NEWS_CHECKS: NewsCheck[] = [
  { step: "analysts", days: 90, providers: ["BRFUPDN"], what: "Analyst actions" },
  { step: "news", days: 7, providers: ["BRFG", "DJNL"], what: "Headlines" },
];

/** The listing to ask IBKR's news for, when it isn't the idea's own. */
export type NewsListing = { conid: number; symbol: string; name: string };

const ASML_NASDAQ: NewsListing = { conid: 117902840, symbol: "ASML", name: "ASML on NASDAQ" };

/**
 * IBKR's free providers file headlines under the US listing only, so these European
 * listings (by conid) use the US one. Listed by hand: matching on ticker or name could
 * pick another company. Checked live on 2026-12-28.
 */
const US_NEWS_LISTINGS: Record<number, NewsListing> = {
  117589399: ASML_NASDAQ, // Euronext Amsterdam
  634508953: ASML_NASDAQ, // Frankfurt
};

export function usNewsListing(conid: number): NewsListing | null {
  return US_NEWS_LISTINGS[conid] ?? null;
}

/** Headlines asked of IBKR per step, and the most shown. */
export const NEWS_REQUEST_MAX = 50;
export const NEWS_SHOWN_MAX = 15;

/** Names for the providers, in case IBKR's list can't be read. */
const KNOWN_NAMES: Record<string, string> = {
  BRFG: "Briefing.com General Market Columns",
  BRFUPDN: "Briefing.com Analyst Actions",
  DJNL: "Dow Jones Newsletters",
};

/** Which of a check's providers the account has. Requesting a missing one fails the whole request (IBKR error 321). */
export function splitProviders(check: NewsCheck, available: NewsProvider[]): { requested: string[]; missing: string[] } {
  const codes = new Set(available.map((p) => p.code));
  return {
    requested: check.providers.filter((c) => codes.has(c)),
    missing: check.providers.filter((c) => !codes.has(c)),
  };
}

/** What gathering one step produced. */
export type NewsCheckResult =
  | { state: "ok"; missing: string[]; result: NewsHeadlines | null }
  | { state: "error"; message: string };

export type NewsEvidenceInput = {
  now: Date;
  providers: NewsProvider[];
  results: { check: NewsCheck; outcome: NewsCheckResult }[];
  /** Set when the headlines come from another listing than the idea's; named in each source. */
  listing?: NewsListing | null;
  /** For the headline times. Undefined is this machine's zone. */
  timeZone?: string;
};

export function newsEvidence(input: NewsEvidenceInput): EvidenceItem[] {
  const at = input.now.toISOString();
  const nameOf = (code: string) => input.providers.find((p) => p.code === code)?.name ?? KNOWN_NAMES[code] ?? code;
  const source = (codes: string[]) => `IBKR news, ${codes.map((c) => `${nameOf(c)} (${c})`).join("; ")}${input.listing ? `, for ${input.listing.name}` : ""}`;
  const items: EvidenceItem[] = [];

  for (const { check, outcome } of input.results) {
    const { step } = check;
    const period = `last ${check.days} days`;
    if (outcome.state === "error") {
      items.push({ step, label: `${check.what}, ${period}`, value: `Not available: ${outcome.message}`, source: "IBKR news", asOf: at });
      continue;
    }
    for (const code of outcome.missing) {
      items.push({ step, label: nameOf(code), value: "Not available on this account", source: `IBKR news providers (${code})`, asOf: at });
    }
    if (!outcome.result) continue;

    // IB Gateway's date window has surprised before (see News.java), so keep only what falls inside it.
    const from = input.now.getTime() - check.days * 86_400_000;
    const inWindow = outcome.result.headlines
      .filter((h) => h.time !== null && Date.parse(h.time) >= from)
      .sort((a, b) => (b.time ?? "").localeCompare(a.time ?? ""));
    const requested = check.providers.filter((c) => !outcome.missing.includes(c));
    if (inWindow.length === 0) {
      items.push({ step, label: `${check.what}, ${period}`, value: "None reported", source: source(requested), asOf: at });
      continue;
    }
    for (const h of inWindow.slice(0, NEWS_SHOWN_MAX)) items.push(headlineItem(step, h, source([h.provider]), input.timeZone));
    const hidden = inWindow.length - NEWS_SHOWN_MAX;
    if (hidden > 0 || outcome.result.hasMore) {
      const value = hidden > 0 ? `${hidden} more not shown` : "IBKR has more than were asked for";
      items.push({ step, label: `More, ${period}`, value, source: "IBKR news", asOf: at });
    }
  }
  return items;
}

function headlineItem(step: NewsStep, h: NewsHeadline, source: string, timeZone: string | undefined): EvidenceItem {
  const when = new Date(h.time as string).toLocaleString("nl-BE", { timeZone, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  return { step, label: when, value: h.headline, source, asOf: h.time as string };
}
