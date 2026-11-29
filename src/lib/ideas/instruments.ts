import type { IdeaInstrument } from "./model";

/** Gateway shapes for symbol search, limited to the fields used. */
export type RawSearchHit = {
  conid?: number | string;
  symbol?: string;
  companyName?: string;
  description?: string;
  sections?: { secType?: string }[];
};

export type RawSecdefEntry = {
  conid: number | string;
  ticker?: string;
  name?: string;
  currency?: string;
  listingExchange?: string;
  assetClass?: string;
  /** "ETF" for ETFs; "COMMON", "ADR", "REIT" and so on for Stocks. */
  type?: string;
};

/** Conids of search hits that list as shares, best match first, without duplicates. */
export function stockConids(hits: RawSearchHit[], limit = 10): number[] {
  const conids = hits
    .filter((h) => !h.sections || h.sections.length === 0 || h.sections.some((s) => s.secType === "STK"))
    .map((h) => Number(h.conid))
    .filter((c) => Number.isInteger(c) && c > 0);
  return [...new Set(conids)].slice(0, limit);
}

/**
 * Instruments a Trade Idea can be about: Stocks and ETFs only, in the order the
 * conids came. Anything that isn't a share listing is left out.
 */
export function toInstruments(conids: number[], secdef: RawSecdefEntry[]): IdeaInstrument[] {
  const byConid = new Map(secdef.map((s) => [Number(s.conid), s]));
  return conids.flatMap((conid) => {
    const s = byConid.get(conid);
    if (!s || s.assetClass !== "STK" || !s.ticker || !s.currency) return [];
    return [
      {
        conid,
        symbol: s.ticker,
        name: s.name ?? s.ticker,
        exchange: s.listingExchange ?? "",
        currency: s.currency,
        type: s.type === "ETF" ? ("ETF" as const) : ("Stock" as const),
      },
    ];
  });
}

/** A query with a space, or longer than any ticker, searches company names instead of symbols. */
export function isNameQuery(query: string): boolean {
  const q = query.trim();
  return q.includes(" ") || q.length > 8;
}
