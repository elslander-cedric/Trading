"use server";

import { randomUUID } from "node:crypto";
import { refresh } from "next/cache";
import { GatewaySessionError, GatewayUnreachableError, gatewayGet } from "@/lib/ibkr/gateway";
import { toInstruments, type RawSecdefEntry } from "@/lib/ideas/instruments";
import {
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
 */

export type SearchResult =
  | { state: "ok"; instruments: IdeaInstrument[] }
  | { state: "logged-out" }
  | { state: "gateway-down" }
  | { state: "error"; message: string };

export async function searchAction(query: unknown): Promise<SearchResult> {
  if (typeof query !== "string" || query.length > 64) return { state: "error", message: "Type a ticker or company name." };
  try {
    return { state: "ok", instruments: await searchInstruments(query) };
  } catch (error) {
    return gatewayFailure(error);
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
    }
    await saveIdea(idea);
    refresh();
    return { ok: true, idea };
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
  const raw = await gatewayGet<{ secdef?: RawSecdefEntry[] }>(`/trsrv/secdef?conids=${conid}`);
  return toInstruments([conid], raw.secdef ?? [])[0] ?? null;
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

function gatewayFailure(error: unknown): SearchResult {
  if (error instanceof GatewaySessionError) return { state: "logged-out" };
  if (error instanceof GatewayUnreachableError) return { state: "gateway-down" };
  return { state: "error", message: error instanceof Error ? error.message : String(error) };
}

function failure(error: unknown): SaveResult {
  if (error instanceof IdeaRuleError) return { ok: false, message: error.message };
  if (error instanceof GatewaySessionError) return { ok: false, message: "The Gateway Session is not logged in." };
  if (error instanceof GatewayUnreachableError) return { ok: false, message: "The IBKR gateway is not running." };
  return { ok: false, message: error instanceof Error ? error.message : String(error) };
}
