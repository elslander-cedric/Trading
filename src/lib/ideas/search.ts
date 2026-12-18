import "server-only";
import { searchContracts } from "../backend/client";
import { toInstruments } from "./instruments";
import type { IdeaInstrument } from "./model";

/** Finds Stocks and ETFs by ticker or company name through the backend (IB Gateway). */
export async function searchInstruments(query: string): Promise<IdeaInstrument[]> {
  const q = query.trim();
  if (q === "") return [];
  return toInstruments(await searchContracts(q));
}
