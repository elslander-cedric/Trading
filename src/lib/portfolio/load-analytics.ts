import "server-only";
import { cache } from "react";
import { BackendDownError, backendPortfolio, contractDetails } from "../backend/client";
import type { BackendPortfolio } from "../backend/portfolio";
import type { FlexDay } from "../flex/flex";
import { loadHistoryDays } from "../history/load-history";
import { dayTypePnl } from "../history/type-pnl";
import {
  buildAllocation,
  buildPerformance,
  holdingsOf,
  liveDay,
  sameAccount,
  yearBefore,
  type Allocation,
  type Classification,
  type NavDay,
  type Performance,
} from "./analytics";

/**
 * Performance and Allocation without PortfolioAnalyst (ADR 0005). Performance is the Flex
 * history plus today's Net Liquidation Value from IB Gateway; Allocation is IB Gateway's
 * Positions with IBKR's industry per contract.
 */

/** Deduplicated per request: Performance and Allocation share one backend call. */
const loadRawPortfolio = cache(() => backendPortfolio());

/**
 * Whether today's live value was added to the Flex history. It is only added when IB Gateway
 * is logged in to the same Account the Flex reports are for; a Paper Account's value is
 * never put after the Account's history.
 */
export type LiveValue =
  | { state: "added"; accountId: string }
  | { state: "not-needed" }
  | { state: "other-account"; flexAccountId: string; gatewayAccountId: string }
  | { state: "unknown-account" }
  | { state: "unavailable"; reason: string };

export type PerformanceResult =
  | {
      state: "ok";
      /** Null when the history has no day in the last 12 months yet. */
      performance: Performance | null;
      /** The start of the last 12 months, ISO. */
      periodStart: string;
      live: LiveValue;
      flexAccountId: string | null;
      fetchedAt: Date;
      stale: boolean;
      backfill: { pending: number[]; error: string | null };
    }
  | { state: "not-configured" }
  | { state: "error"; message: string };

const num = (v: string | undefined) => (v === undefined || v === "" ? 0 : Number(v));

/** The days Flex reported a Net Liquidation Value for, with that day's deposits and withdrawals. */
function navDays(days: FlexDay[]): NavDay[] {
  return days
    .filter((d) => d.changeInNav?.endingValue !== undefined)
    .map((d) => {
      const pnl = dayTypePnl(d);
      return { date: d.date, start: num(d.changeInNav?.startingValue), end: pnl.nav, deposits: pnl.deposits };
    });
}

async function live(history: NavDay[], flexAccountId: string | null, today: string): Promise<{ value: LiveValue; day: NavDay | null }> {
  if (history.length === 0 || history[history.length - 1].date >= today) return { value: { state: "not-needed" }, day: null };
  let raw: BackendPortfolio;
  try {
    raw = await loadRawPortfolio();
  } catch (error) {
    const reason = error instanceof BackendDownError ? "the backend is not running" : error instanceof Error ? error.message : String(error);
    return { value: { state: "unavailable", reason }, day: null };
  }
  const match = sameAccount(flexAccountId, raw.accountId);
  if (match === "unknown") return { value: { state: "unknown-account" }, day: null };
  if (match === "other") return { value: { state: "other-account", flexAccountId: flexAccountId!, gatewayAccountId: raw.accountId }, day: null };
  const nlv = raw.totals.netLiquidation;
  if (nlv === null) return { value: { state: "unavailable", reason: "IBKR has not sent the Net Liquidation Value yet" }, day: null };
  return { value: { state: "added", accountId: raw.accountId }, day: liveDay(history, today, nlv) };
}

/** The last 12 months' Time-weighted and Money-weighted Return. */
export async function loadPerformance(): Promise<PerformanceResult> {
  const history = await loadHistoryDays();
  if (history.state !== "ok") return history;

  const today = new Date().toISOString().slice(0, 10);
  const days = navDays(history.days);
  const added = await live(days, history.accountId, today);
  const all = added.day ? [...days, added.day] : days;
  const baseCurrency = history.days.at(-1)?.changeInNav?.currency ?? "EUR";
  const periodStart = yearBefore(today);
  return {
    state: "ok",
    performance: buildPerformance(all, periodStart, today, baseCurrency),
    periodStart,
    live: added.value,
    flexAccountId: history.accountId,
    fetchedAt: history.fetchedAt,
    stale: history.stale,
    backfill: history.backfill,
  };
}

// --- Allocation ---

export type AllocationResult =
  | {
      state: "ok";
      allocation: Allocation;
      /** The Account IB Gateway is logged in to. */
      accountId: string;
      loadedAt: Date;
      /** Set when IBKR's industries could not be fetched, so Sector is incomplete. */
      sectorNote: string | null;
    }
  | { state: "backend-down"; reason: string }
  | { state: "unavailable"; reason: string };

/** IBKR's industry never changes for a contract, so it is asked once per contract id. */
const classes = ((globalThis as { __classes?: Map<number, Classification> }).__classes ??= new Map());
/** The backend's limit per "contracts" request. */
const MAX_CONIDS = 50;

async function lookUp(conIds: number[]): Promise<void> {
  const missing = [...new Set(conIds)].filter((id) => !classes.has(id));
  for (let i = 0; i < missing.length; i += MAX_CONIDS) {
    const batch = missing.slice(i, i + MAX_CONIDS);
    const found = await contractDetails(batch);
    for (const c of found) classes.set(c.conId, { industry: c.industry, category: c.category, underConId: c.underConId });
    // Ids IBKR doesn't know: remember that too, rather than asking on every refresh.
    for (const id of batch) if (!classes.has(id)) classes.set(id, { industry: null, category: null, underConId: null });
  }
}

/** The Positions' classifications, then their Underlyings' for those IBKR leaves unclassified (Options, CFDs). */
async function classify(conIds: number[]): Promise<void> {
  await lookUp(conIds);
  const underlyings = conIds.map((id) => classes.get(id)).filter((c) => c && !c.industry && c.underConId).map((c) => c!.underConId!);
  await lookUp(underlyings);
}

/** The Account split by Instrument Type, sector and currency, from IB Gateway. */
export async function loadAllocation(): Promise<AllocationResult> {
  let raw: BackendPortfolio;
  try {
    raw = await loadRawPortfolio();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return error instanceof BackendDownError ? { state: "backend-down", reason } : { state: "unavailable", reason };
  }
  const nlv = raw.totals.netLiquidation;
  if (nlv === null) return { state: "unavailable", reason: "IBKR has not sent the Account's values yet." };

  let sectorNote: string | null = null;
  try {
    await classify(raw.positions.map((p) => p.conid));
  } catch (error) {
    console.warn("Contract industries could not be fetched:", error instanceof Error ? error.message : error);
    sectorNote = "IBKR's industries could not be fetched; Positions without one are shown as not classified.";
  }

  try {
    const cash = raw.cash.map((c) => {
      const rate = c.exchangeRate ?? raw.exchangeRates[c.currency];
      if (rate === undefined) throw new Error(`IBKR sent no exchange rate for ${c.currency} cash.`);
      return { currency: c.currency, baseValue: c.balance * rate };
    });
    return {
      state: "ok",
      allocation: buildAllocation(holdingsOf(raw, classes), cash, nlv),
      accountId: raw.accountId,
      loadedAt: new Date(),
      sectorNote,
    };
  } catch (error) {
    return { state: "unavailable", reason: error instanceof Error ? error.message : String(error) };
  }
}
