import type { BackendInstrument } from "../backend/market";
import type { IdeaInstrument } from "./model";

/**
 * Instruments a Trade Idea can be about: Stocks and ETFs only, in the order the
 * contracts came, without duplicates. Anything that isn't a share listing is left out.
 */
export function toInstruments(contracts: BackendInstrument[]): IdeaInstrument[] {
  const seen = new Set<number>();
  return contracts.flatMap((c) => {
    if (c.secType !== "STK" || !c.symbol || !c.currency || seen.has(c.conId)) return [];
    seen.add(c.conId);
    return [
      {
        conid: c.conId,
        symbol: c.symbol,
        name: c.name || c.symbol,
        exchange: c.exchange ?? "",
        currency: c.currency,
        type: c.stockType === "ETF" ? ("ETF" as const) : ("Stock" as const),
      },
    ];
  });
}
