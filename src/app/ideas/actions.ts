"use server";

import { randomUUID } from "node:crypto";
import { refresh } from "next/cache";
import { BackendDownError, contractDetails } from "@/lib/backend/client";
import { GatewaySessionError, GatewayUnreachableError } from "@/lib/ibkr/gateway";
import { toInstruments } from "@/lib/ideas/instruments";
import { SCAN_MARKETS } from "@/lib/ideas/checklist";
import { dailyBars, gatherChecklist, quotes, type Checklist } from "@/lib/ideas/gather";
import { chartSeries, type Quote } from "@/lib/ideas/checklist";
import { runScan } from "@/lib/ideas/scanner";
import { isMarket, isPreset, scanConids, scanRequest, SCREENER_PRESETS } from "@/lib/ideas/screener";
import {
  addEvidence,
  editIdea,
  IdeaRuleError,
  newIdea,
  transition,
  type IdeaContext,
  type IdeaDraft,
  type IdeaInstrument,
  type IdeaTransition,
  type TradeIdea,
} from "@/lib/ideas/model";
import { searchInstruments } from "@/lib/ideas/search";
import { getIdea, saveIdea } from "@/lib/ideas/store";
import { loadPortfolio } from "@/lib/portfolio/load";

/**
 * Server Actions for Trade Ideas. They can be reached by any POST to the app, so
 * every input is checked here, and the Instrument is always looked up again on the
 * server rather than taken from the browser. None of them sends anything to the broker.
 * Market data comes from IB Gateway through the backend (ADR 0005); the held quantity
 * still comes from the Client Portal gateway until the Portfolio tab moves.
 */

export type SearchResult =
  | { state: "ok"; instruments: IdeaInstrument[] }
  | { state: "backend-down" }
  | { state: "error"; message: string };

export async function searchAction(query: unknown): Promise<SearchResult> {
  if (typeof query !== "string" || query.length > 64) return { state: "error", message: "Type a ticker or company name." };
  try {
    return { state: "ok", instruments: await searchInstruments(query) };
  } catch (error) {
    return searchFailure(error);
  }
}

/** The editable fields, as the form sends them. */
export type IdeaFields = Omit<IdeaDraft, "instrument">;

export type SaveResult = { ok: true; idea: TradeIdea } | { ok: false; message: string };

/** Creates an idea (with `conid`) or edits one (with `id`), then optionally marks it Ready. */
export async function saveIdeaAction(
  target: { id: string } | { conid: number },
  fields: unknown,
  markReady: boolean,
): Promise<SaveResult> {
  try {
    const parsed = parseFields(fields);
    const now = new Date();
    let idea: TradeIdea;
    if ("id" in target) {
      const existing = await getIdea(String(target.id));
      if (!existing) return { ok: false, message: "That Trade Idea no longer exists." };
      const context = await contextFor(existing.instrument.conid);
      idea = editIdea(existing, { ...parsed, instrument: existing.instrument }, context, now);
      if (markReady && idea.state === "draft") idea = transition(idea, "ready", context, now);
    } else {
      const instrument = await lookUpInstrument(Number(target.conid));
      if (!instrument) return { ok: false, message: "Trade Ideas can only be about a Stock or an ETF." };
      const context = await contextFor(instrument.conid);
      idea = newIdea({ ...parsed, instrument }, randomUUID(), now);
      if (markReady) idea = transition(idea, "ready", context, now);
      // Freeze the Evidence as it is now. Without IB Gateway the idea is saved without it.
      try {
        idea = addEvidence(idea, (await gatherChecklist(instrument)).evidence, now);
      } catch (error) {
        console.warn("Evidence not gathered:", error instanceof Error ? error.message : error);
      }
    }
    await saveIdea(idea);
    refresh();
    return { ok: true, idea };
  } catch (error) {
    return failure(error);
  }
}

/** Gathers the checklist again and freezes it as a new Evidence version, keeping the old ones. */
export async function refreshEvidenceAction(id: unknown): Promise<SaveResult> {
  if (typeof id !== "string") return { ok: false, message: "Not a valid Trade Idea." };
  try {
    const existing = await getIdea(id);
    if (!existing) return { ok: false, message: "That Trade Idea no longer exists." };
    const idea = addEvidence(existing, (await gatherChecklist(existing.instrument)).evidence, new Date());
    await saveIdea(idea);
    refresh();
    return { ok: true, idea };
  } catch (error) {
    return failure(error);
  }
}

export type ChecklistResult = { ok: true; checklist: Checklist } | { ok: false; message: string };

/** A live checklist for an Instrument, not saved: the preview while a new idea is being written. */
export async function checklistAction(conid: unknown): Promise<ChecklistResult> {
  try {
    const instrument = await lookUpInstrument(Number(conid));
    if (!instrument) return { ok: false, message: "Trade Ideas can only be about a Stock or an ETF." };
    return { ok: true, checklist: await gatherChecklist(instrument) };
  } catch (error) {
    return failure(error);
  }
}

export type PriceResult = { ok: true; quote: Quote | null; chart: Checklist["chart"] } | { ok: false; message: string };

/** The current price and the chart, shown next to an idea's frozen Evidence. */
export async function priceAction(conid: unknown): Promise<PriceResult> {
  const id = Number(conid);
  if (!Number.isInteger(id) || id <= 0) return { ok: false, message: "Not a valid Instrument." };
  try {
    const [byConid, bars] = await Promise.all([quotes([id]), dailyBars(id)]);
    return { ok: true, quote: byConid.get(id) ?? null, chart: chartSeries(bars) };
  } catch (error) {
    return failure(error);
  }
}

export type ScreenerRow = { instrument: IdeaInstrument; last: number | null; changePct: number | null };
/** `precise` is false when IBKR warned that, without real-time data for the market, the scan is not exact. */
export type ScreenerResult = { ok: true; rows: ScreenerRow[]; availability: string | null; precise: boolean } | { ok: false; message: string };

/** Runs a screener preset on one market. Results are Stocks and ETFs only, in the scanner's order. */
export async function screenerAction(preset: unknown, market: unknown, minPrice: unknown, minAvgVolume: unknown): Promise<ScreenerResult> {
  if (!isPreset(preset) || !isMarket(market)) return { ok: false, message: "Choose a preset and a market." };
  try {
    const request = scanRequest(SCREENER_PRESETS[preset].scanType, SCAN_MARKETS[market], {
      minPrice: price(minPrice),
      minAvgVolume: price(minAvgVolume),
    });
    const scan = await runScan(request);
    const conids = scanConids(scan).slice(0, 25);
    if (conids.length === 0) return { ok: true, rows: [], availability: null, precise: scan.precise };
    const instruments = toInstruments(await contractDetails(conids));
    const byConid = await quotes(instruments.map((i) => i.conid));
    const rows = instruments.map((instrument) => {
      const q = byConid.get(instrument.conid);
      return { instrument, last: q?.last ?? null, changePct: q?.changePct ?? null };
    });
    const availability = [...byConid.values()].find((q) => q?.availability)?.availability ?? null;
    return { ok: true, rows, availability, precise: scan.precise };
  } catch (error) {
    return failure(error);
  }
}

export async function transitionAction(id: unknown, to: unknown): Promise<SaveResult> {
  const allowed: IdeaTransition[] = ["ready", "draft", "dropped", "reopen"];
  if (typeof id !== "string" || !allowed.includes(to as IdeaTransition)) return { ok: false, message: "Not a valid change." };
  try {
    const existing = await getIdea(id);
    if (!existing) return { ok: false, message: "That Trade Idea no longer exists." };
    const idea = transition(existing, to as IdeaTransition, await contextFor(existing.instrument.conid), new Date());
    await saveIdea(idea);
    refresh();
    return { ok: true, idea };
  } catch (error) {
    return failure(error);
  }
}

// --- helpers ---

async function lookUpInstrument(conid: number): Promise<IdeaInstrument | null> {
  if (!Number.isInteger(conid) || conid <= 0) return null;
  return toInstruments(await contractDetails([conid]))[0] ?? null;
}

/** The held quantity, or null when the Account can't be read. */
async function contextFor(conid: number): Promise<IdeaContext> {
  const result = await loadPortfolio();
  if (result.state !== "ok") return { heldQuantity: null };
  const position = result.portfolio.positions.find((p) => p.conid === conid);
  return { heldQuantity: position?.quantity ?? 0 };
}

function parseFields(input: unknown): IdeaFields {
  if (!input || typeof input !== "object") throw new IdeaRuleError("The form sent nothing.");
  const f = input as Record<string, unknown>;
  const side = f.side === "buy" || f.side === "sell" ? f.side : null;
  if (!side) throw new IdeaRuleError("Choose buy or sell.");
  const reason = typeof f.reason === "string" ? f.reason.slice(0, 2000) : "";
  const actBy = typeof f.actBy === "string" && /^\d{4}-\d{2}-\d{2}$/.test(f.actBy) ? f.actBy : null;
  return {
    side,
    reason,
    entryLimit: price(f.entryLimit),
    quantity: price(f.quantity),
    stopLevel: price(f.stopLevel),
    targetLevel: price(f.targetLevel),
    actBy,
  };
}

function price(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value < 1e9 ? value : null;
}

function searchFailure(error: unknown): SearchResult {
  if (error instanceof BackendDownError) return { state: "backend-down" };
  return { state: "error", message: error instanceof Error ? error.message : String(error) };
}

function failure(error: unknown): { ok: false; message: string } {
  if (error instanceof IdeaRuleError) return { ok: false, message: error.message };
  if (error instanceof BackendDownError) return { ok: false, message: "The trading backend is not running. Start it with scripts/start.sh." };
  if (error instanceof GatewaySessionError) return { ok: false, message: "The Gateway Session is not logged in." };
  if (error instanceof GatewayUnreachableError) return { ok: false, message: "The IBKR gateway is not running." };
  return { ok: false, message: error instanceof Error ? error.message : String(error) };
}
