import "server-only";
import { contractDetails } from "../backend/client";
import { finnhubSymbol } from "../ideas/finnhub";
import { toInstruments } from "../ideas/instruments";
import { effectiveState, type IdeaInstrument } from "../ideas/model";
import { listIdeas } from "../ideas/store";
import { loadPortfolioFromBackend } from "../portfolio/load-backend";
import { prepareEuropean } from "./european-gather";
import { resultsFor } from "./gather";
import { mergeInterests, sortRows, type Company, type Interest, type ResultsReason, type ResultsRow } from "./results";
import { listFollowed } from "./store";

/** Upcoming results for Stock Positions, the Stocks behind held Options and CFDs, open Trade Ideas and followed Stocks. */

export type UpcomingResults = { rows: ResultsRow[]; etfs: number; today: string; /** What is missing from the list, and why. */ notes: string[] };

type Contract = { instrument: IdeaInstrument | null; underConId: number | null };
// A contract's listing and Underlying don't change, so each is asked once.
const contracts = ((globalThis as { __resultsContracts?: Map<number, Contract> }).__resultsContracts ??= new Map());
const MAX_CONIDS = 50; // the backend's limit per request
const PARALLEL = 5; // well under Finnhub's limit of 30 requests a second

async function lookUp(conids: number[]): Promise<void> {
  const missing = [...new Set(conids)].filter((id) => !contracts.has(id));
  for (let i = 0; i < missing.length; i += MAX_CONIDS) {
    for (const c of await contractDetails(missing.slice(i, i + MAX_CONIDS))) {
      contracts.set(c.conId, { instrument: toInstruments([c])[0] ?? null, underConId: c.underConId });
    }
  }
}

async function loadCompanies(today: string): Promise<{ companies: Company[]; etfs: number; notes: string[] }> {
  const notes: string[] = [];
  const interests: Interest[] = [];
  const add = (instrument: IdeaInstrument, reason: ResultsReason) => {
    const { conid, symbol, name, exchange, type } = instrument;
    interests.push({ conid, symbol, name, exchange, type, reason });
  };

  const account = await loadPortfolioFromBackend();
  if (account.state !== "ok") {
    notes.push(`Positions are left out: ${account.state === "backend-down" ? "the trading backend is not running" : account.reason}.`);
  } else {
    const held = account.portfolio.positions.filter((p) => p.quantity !== 0);
    try {
      await lookUp(held.map((p) => p.conid));
      await lookUp(held.flatMap((p) => contracts.get(p.conid)?.underConId ?? []));
    } catch (error) {
      console.warn("Contracts for the results list could not be fetched:", error instanceof Error ? error.message : error);
    }
    const unknown: string[] = [];
    for (const p of held) {
      const contract = contracts.get(p.conid);
      const underlying = contract?.underConId ? contracts.get(contract.underConId) : undefined;
      if (contract?.instrument) add(contract.instrument, "Position");
      else if (underlying?.instrument) add(underlying.instrument, p.kind === "option" ? "Option" : "CFD");
      else if (!contract || (contract.underConId && !underlying)) unknown.push(p.symbol);
      // Anything else, such as an index Option, has no company behind it.
    }
    if (unknown.length > 0) notes.push(`IBKR gave no contract details for ${unknown.join(", ")}, so they are left out.`);
  }

  try {
    for (const idea of await listIdeas()) {
      const state = effectiveState(idea, today);
      if (state === "draft" || state === "ready") add(idea.instrument, "Trade Idea");
    }
  } catch (error) {
    notes.push(`Trade Ideas are left out: ${error instanceof Error ? error.message : String(error)}`);
  }

  try {
    for (const instrument of await listFollowed()) add(instrument, "Followed");
  } catch (error) {
    notes.push(`Followed Stocks are left out: ${error instanceof Error ? error.message : String(error)}`);
  }

  return { ...mergeInterests(interests), notes };
}

/** The same Stocks as Finnhub tickers, to mark them in the US results calendar. Asks no provider anything. */
export async function loadOwnUsTickers(): Promise<{ tickers: string[]; notes: string[] }> {
  const { companies, notes } = await loadCompanies(new Date().toISOString().slice(0, 10));
  return { tickers: companies.flatMap((c) => finnhubSymbol(c) ?? []), notes };
}

export async function loadUpcomingResults(): Promise<UpcomingResults> {
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const { companies, etfs, notes } = await loadCompanies(today);
  await prepareEuropean(companies.filter((c) => finnhubSymbol(c) === null), now);
  const rows: ResultsRow[] = [];
  for (let i = 0; i < companies.length; i += PARALLEL) {
    rows.push(...(await Promise.all(companies.slice(i, i + PARALLEL).map(async (c) => ({ ...c, ...(await resultsFor(c, now)) })))));
  }
  return { rows: sortRows(rows), etfs, today, notes };
}
