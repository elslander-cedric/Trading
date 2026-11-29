import "server-only";
import { gatewayGet } from "../ibkr/gateway";
import { isNameQuery, stockConids, toInstruments, type RawSearchHit, type RawSecdefEntry } from "./instruments";
import type { IdeaInstrument } from "./model";

/** Finds Stocks and ETFs by ticker or company name through the gateway. */
export async function searchInstruments(query: string): Promise<IdeaInstrument[]> {
  const q = query.trim();
  if (q === "") return [];
  // Several /iserver endpoints only work after the account list is loaded.
  await gatewayGet("/iserver/accounts");
  const params = new URLSearchParams({ symbol: q, secType: "STK" });
  if (isNameQuery(q)) params.set("name", "true");
  const hits = await gatewayGet<RawSearchHit[] | { error?: string }>(`/iserver/secdef/search?${params}`);
  if (!Array.isArray(hits)) return [];
  const conids = stockConids(hits);
  if (conids.length === 0) return [];
  const raw = await gatewayGet<{ secdef?: RawSecdefEntry[] }>(`/trsrv/secdef?conids=${conids.join(",")}`);
  return toInstruments(conids, raw.secdef ?? []);
}
