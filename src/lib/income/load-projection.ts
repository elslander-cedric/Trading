import "server-only";
import { BackendDownError, backendPortfolio } from "../backend/client";
import type { FlexDay } from "../flex/flex";
import { loadHistoryDays } from "../history/load-history";
import { sameAccount } from "../portfolio/analytics";
import { dividendPayments, projectDividends, type DividendProjection, type HeldInstrument } from "./projection";

/**
 * Projected dividend income from the Flex history (always the live Account's) and the
 * Instruments held now. Those come from IB Gateway when it is logged in to the Flex report's
 * Account; otherwise from the Flex report itself: its Open Positions when the query has
 * them, else the last day's Prior Period Positions, which carry no quantity or value.
 */

/** Why IB Gateway's Positions were not used. */
export type GatewayNote =
  | { state: "other-account"; flexAccountId: string; gatewayAccountId: string }
  | { state: "unknown-account" }
  | { state: "unavailable"; reason: string };

export type HoldingsSource =
  | { kind: "gateway"; accountId: string }
  | { kind: "flex-open-positions"; date: string; note: GatewayNote }
  | { kind: "flex-prior-positions"; date: string; note: GatewayNote };

export type ProjectionResult =
  | {
      state: "ok";
      projection: DividendProjection;
      source: HoldingsSource;
      baseCurrency: string;
      flexAccountId: string | null;
      /** The first day of the Flex history, ISO; payments before it are not seen. */
      historyFrom: string | null;
      fetchedAt: Date;
      stale: boolean;
      backfill: { pending: number[]; error: string | null };
    }
  | { state: "not-configured" }
  | { state: "error"; message: string };

const num = (v: string | undefined) => (v === undefined || v === "" ? null : Number(v));

/** Stocks and ETFs only: Options and CFDs pay no dividends. */
function fromFlex(day: FlexDay, rows: Record<string, string | undefined>[], withAmounts: boolean): HeldInstrument[] {
  return rows
    .filter((r) => r.assetCategory === "STK" && r.symbol)
    .map((r) => ({
      conid: r.conid ?? r.symbol!,
      symbol: r.symbol!,
      currency: r.currency ?? day.changeInNav?.currency ?? "",
      quantity: withAmounts ? num(r.position) : null,
      value: withAmounts ? num(r.positionValue) : null,
    }));
}

export async function loadDividendProjection(): Promise<ProjectionResult> {
  const history = await loadHistoryDays();
  if (history.state !== "ok") return history;

  const today = new Date().toISOString().slice(0, 10);
  const lastDay = history.days.at(-1);
  const baseCurrency = lastDay?.changeInNav?.currency ?? "EUR";
  let fxToBase: Record<string, number> = lastDay?.conversionRates ?? {};
  let holdings: HeldInstrument[] = [];
  let source: HoldingsSource | null = null;
  let note: GatewayNote;
  try {
    const raw = await backendPortfolio();
    const match = sameAccount(history.accountId, raw.accountId);
    note =
      match === "other"
        ? { state: "other-account", flexAccountId: history.accountId!, gatewayAccountId: raw.accountId }
        : { state: "unknown-account" };
    if (match === "same") {
      holdings = raw.positions
        .filter((p) => p.secType === "STK")
        .map((p) => ({ conid: String(p.conid), symbol: p.symbol, currency: p.currency, quantity: p.quantity, value: p.marketValue }));
      fxToBase = { ...fxToBase, ...raw.exchangeRates };
      source = { kind: "gateway", accountId: raw.accountId };
    }
  } catch (error) {
    const reason = error instanceof BackendDownError ? "the backend is not running" : error instanceof Error ? error.message : String(error);
    note = { state: "unavailable", reason };
  }

  if (source === null) {
    const withOpen = history.days.findLast((d) => d.openPositions !== undefined);
    if (withOpen) {
      holdings = fromFlex(withOpen, withOpen.openPositions!, true);
      fxToBase = { ...fxToBase, ...withOpen.conversionRates };
      source = { kind: "flex-open-positions", date: withOpen.date, note };
    } else {
      holdings = lastDay ? fromFlex(lastDay, lastDay.priorPeriodPositions, false) : [];
      source = { kind: "flex-prior-positions", date: lastDay?.date ?? today, note };
    }
  }

  return {
    state: "ok",
    projection: projectDividends({ payments: dividendPayments(history.days), holdings, fxToBase, baseCurrency, today }),
    source,
    baseCurrency,
    flexAccountId: history.accountId,
    historyFrom: history.days[0]?.date ?? null,
    fetchedAt: history.fetchedAt,
    stale: history.stale,
    backfill: history.backfill,
  };
}
