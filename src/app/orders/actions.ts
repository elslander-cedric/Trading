"use server";

import { refresh } from "next/cache";
import {
  BackendDownError,
  cancelOrder,
  contractDetails,
  marketSnapshots,
  openOrders,
  orderJournal,
  reviewOrder,
  setTradingMode,
  submitOrder,
  tradingMode,
} from "@/lib/backend/client";
import type { JournalEntry, OrderReview, OrderSubmission, TimeInForce, TradingModeInfo, WorkingOrder } from "@/lib/backend/orders";
import type { BackendQuote } from "@/lib/backend/market";
import { toInstruments } from "@/lib/ideas/instruments";
import { IdeaRuleError, markOrdered, type IdeaInstrument } from "@/lib/ideas/model";
import { getIdea, saveIdea } from "@/lib/ideas/store";
import type { ComboDraft } from "@/lib/orders/combo";
import { loadTicketSettings } from "@/lib/orders/local-config";
import { loadPortfolioFromBackend } from "@/lib/portfolio/load-backend";

/**
 * Server Actions for the order ticket, the Order Review and Trading Mode. They only carry
 * requests: every guard is in the backend's order engine (ADR 0007), which checks each order
 * again whatever the browser sent. They can be reached by any POST to the app, so every
 * input is still checked here, to turn a bad request into a plain message.
 */

type Failure = { ok: false; message: string };

export type ModeResult = { ok: true; info: TradingModeInfo } | Failure;

export async function tradingModeAction(): Promise<ModeResult> {
  try {
    return { ok: true, info: await tradingMode() };
  } catch (error) {
    return failure(error);
  }
}

/** Switches mode; the engine refuses Trading Mode when it may not start and says why. */
export async function setTradingModeAction(mode: unknown): Promise<ModeResult> {
  if (mode !== "trading" && mode !== "read-only") return { ok: false, message: "Not a mode." };
  try {
    return { ok: true, info: await setTradingMode(mode) };
  } catch (error) {
    return failure(error);
  }
}

/** What the ticket shows next to the order: the Instrument, its price, the Position and the Account's size. */
export type TicketContext = {
  instrument: IdeaInstrument;
  /** Bid, ask, last and close, real-time when subscribed, else delayed or frozen. */
  quote: BackendQuote | null;
  /** Shares held now; null when the Account can't be read. */
  held: number | null;
  account: { baseCurrency: string; netLiquidation: number; toBase: number | null } | null;
  /** A Trade Idea's order is flagged when the live price is more than this from its entry (orders.properties). */
  ideaEntryDriftPercent: number;
};

export type TicketContextResult = ({ ok: true } & TicketContext) | Failure;

/** For a Stock or ETF, or a Combo's Underlying. */
export async function ticketContextAction(conid: unknown): Promise<TicketContextResult> {
  const id = Number(conid);
  if (!Number.isInteger(id) || id <= 0) return { ok: false, message: "Not a valid Instrument." };
  try {
    const [instrument] = toInstruments(await contractDetails([id]));
    if (!instrument) return { ok: false, message: "The order ticket takes Stocks and ETFs, and Options from the Combo builder." };
    const [[quote], portfolio, settings] = await Promise.all([marketSnapshots([id]), loadPortfolioFromBackend(), loadTicketSettings()]);
    let held: number | null = null;
    let account: TicketContext["account"] = null;
    if (portfolio.state === "ok") {
      const p = portfolio.portfolio;
      held = p.positions.find((x) => x.conid === id)?.quantity ?? 0;
      account = { baseCurrency: p.baseCurrency, netLiquidation: p.totals.netLiquidation, toBase: portfolio.exchangeRates[instrument.currency] ?? null };
    }
    return { ok: true, instrument, quote: quote ?? null, held, account, ideaEntryDriftPercent: settings.ideaEntryDriftPercent };
  } catch (error) {
    return failure(error);
  }
}

export type ReviewResult = { ok: true; review: OrderReview } | Failure;

/** A Stock or ETF limit order. A sell only reduces a Position: the engine refuses anything else. */
export async function reviewStockAction(order: unknown): Promise<ReviewResult> {
  if (!order || typeof order !== "object") return { ok: false, message: "The ticket sent nothing." };
  const o = order as Record<string, unknown>;
  const conId = Number(o.conId);
  const quantity = Number(o.quantity);
  const limitPrice = Number(o.limitPrice);
  if (!Number.isInteger(conId) || conId <= 0) return { ok: false, message: "Not a valid Instrument." };
  if (o.action !== "BUY" && o.action !== "SELL") return { ok: false, message: "Choose buy or sell." };
  if (!Number.isInteger(quantity) || quantity < 1) return { ok: false, message: "Set a quantity of at least 1 whole share." };
  if (!Number.isFinite(limitPrice) || limitPrice <= 0) return { ok: false, message: "Set a limit price above 0." };
  try {
    const tradeIdeaId = await ideaId(o.tradeIdeaId);
    return {
      ok: true,
      review: await reviewOrder({ action: o.action, quantity, orderType: "LMT", limitPrice, timeInForce: tif(o.timeInForce), conId, ...(tradeIdeaId ? { tradeIdeaId } : {}) }),
    };
  } catch (error) {
    return failure(error);
  }
}

/** A Combo from the Combo builder, or a single Option as a one-Leg Combo, at a net limit price (negative for a credit). */
export async function reviewComboAction(combo: unknown, limitPrice: unknown, timeInForce: unknown): Promise<ReviewResult> {
  const draft = comboDraft(combo);
  if (!draft) return { ok: false, message: "The Combo is not complete. Build it again in the Combo builder." };
  const price = Number(limitPrice);
  if (!Number.isFinite(price) || price === 0) return { ok: false, message: "Set a net limit price." };
  try {
    return { ok: true, review: await reviewOrder({ combo: draft, limitPrice: price, timeInForce: tif(timeInForce) }) };
  } catch (error) {
    return failure(error);
  }
}

export type SubmitResult = { ok: true; submission: OrderSubmission } | Failure;

/**
 * Transmits a passed review. The engine checks the mode, the 60 seconds and the guards again.
 * An order placed from a Trade Idea marks the idea Ordered; the link is the backend's own
 * Order Journal entry, not anything the browser says.
 */
export async function submitOrderAction(reviewId: unknown): Promise<SubmitResult> {
  if (typeof reviewId !== "string" || !/^[A-Za-z0-9-]{1,64}$/.test(reviewId)) return { ok: false, message: "Not a review." };
  try {
    const submission = await submitOrder(reviewId);
    try {
      const entry = (await orderJournal(50)).find((e) => e.id === submission.journalId);
      const idea = entry?.tradeIdeaId ? await getIdea(entry.tradeIdeaId) : null;
      if (idea && (idea.state === "draft" || idea.state === "ready")) await saveIdea(markOrdered(idea, new Date()));
    } catch (error) {
      console.warn("The Trade Idea was not marked Ordered:", error instanceof Error ? error.message : error);
    }
    refresh();
    return { ok: true, submission };
  } catch (error) {
    return failure(error);
  }
}

/** Cancels an order this app placed, by its Order Journal id. */
export async function cancelOrderAction(journalId: unknown): Promise<SubmitResult> {
  if (typeof journalId !== "string" || !/^[A-Za-z0-9-]{1,64}$/.test(journalId)) return { ok: false, message: "Not an order of this app." };
  try {
    const submission = await cancelOrder(journalId);
    refresh();
    return { ok: true, submission };
  } catch (error) {
    return failure(error);
  }
}

export type OrdersResult = { ok: true; open: WorkingOrder[]; journal: JournalEntry[] } | Failure;

/** Working orders at IBKR and the Order Journal, newest first. */
export async function ordersAction(): Promise<OrdersResult> {
  try {
    const [open, journal] = await Promise.all([openOrders(), orderJournal(50)]);
    return { ok: true, open, journal };
  } catch (error) {
    return failure(error);
  }
}

// --- helpers ---

function tif(value: unknown): TimeInForce {
  return value === "GTC" ? "GTC" : "DAY";
}

/** A Trade Idea's id, only when that idea exists and is open. */
async function ideaId(value: unknown): Promise<string | null> {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || !/^[A-Za-z0-9-]{1,64}$/.test(value)) throw new IdeaRuleError("Not a valid Trade Idea.");
  const idea = await getIdea(value);
  if (!idea) throw new IdeaRuleError("That Trade Idea no longer exists.");
  if (idea.state !== "draft" && idea.state !== "ready") throw new IdeaRuleError(`The Trade Idea is ${idea.state}, so it can't be ordered.`);
  return idea.id;
}

const posInt = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v >= 1;

/** The draft's shape only; the engine reads the Legs again from IBKR. */
function comboDraft(value: unknown): ComboDraft | null {
  if (!value || typeof value !== "object") return null;
  const d = value as ComboDraft;
  if (!d.underlying || !posInt(d.underlying.conid) || typeof d.underlying.symbol !== "string" || typeof d.underlying.currency !== "string") return null;
  if (typeof d.tradingClass !== "string" || !posInt(d.multiplier) || !posInt(d.quantity) || d.quantity > 1000) return null;
  if (!Array.isArray(d.legs) || d.legs.length < 1 || d.legs.length > 4) return null;
  for (const l of d.legs) {
    if (!posInt(l.conid) || (l.action !== "BUY" && l.action !== "SELL") || (l.right !== "C" && l.right !== "P") || !posInt(l.ratio)) return null;
    if (typeof l.strike !== "number" || typeof l.expiry !== "string") return null;
  }
  return d;
}

function failure(error: unknown): Failure {
  if (error instanceof IdeaRuleError) return { ok: false, message: error.message };
  if (error instanceof BackendDownError) return { ok: false, message: "The trading backend is not running. Start it with scripts/start.sh." };
  return { ok: false, message: error instanceof Error ? error.message : String(error) };
}
