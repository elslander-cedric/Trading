import type { BackendOption, BackendPortfolio, BackendPosition } from "../backend/portfolio";
import { daysToExpiry, toIsoDate, type OptionDetails, type Portfolio, type Position } from "./model";

/** Pure translation from the backend's Account (IB Gateway, ADR 0005) into the Portfolio the app shows. */

export type BackendPortfolioView = {
  portfolio: Portfolio;
  /** conid → IBKR's stock type ("ETF", "COMMON", ...), for splitByType. */
  stockTypes: Map<number, string>;
  /** Base Currency per unit of each currency the Account uses, the Base Currency included. */
  exchangeRates: Record<string, number>;
};

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/** "AAPL JAN2027 250 C", the way the Client Portal gateway named Options. */
export function optionName(o: BackendOption): string {
  const expiry = o.expiry ? `${MONTHS[+o.expiry.slice(4, 6) - 1]}${o.expiry.slice(0, 4)} ` : "";
  return `${o.underlying} ${expiry}${o.strike} ${o.right}`;
}

function optionDetails(raw: BackendPosition, o: BackendOption, now: Date): OptionDetails | undefined {
  if (!o.expiry) return undefined;
  return {
    underlying: o.underlying,
    right: o.right === "P" ? "put" : "call",
    strike: o.strike,
    expiry: toIsoDate(o.expiry),
    daysToExpiry: daysToExpiry(o.expiry, now),
    multiplier: raw.multiplier,
    delta: o.delta,
    gamma: o.gamma,
    theta: o.theta,
    vega: o.vega,
    impliedVolatility: o.impliedVolatility === null ? null : Math.round(o.impliedVolatility * 10_000) / 100,
    positionDelta: o.delta === null ? null : Math.round(o.delta * raw.quantity * raw.multiplier * 100) / 100,
  };
}

function rateOf(raw: BackendPortfolio, currency: string, what: string): number {
  const rate = raw.exchangeRates[currency];
  if (rate === undefined) throw new Error(`IBKR sent no exchange rate for ${currency}; cannot value ${what}.`);
  return rate;
}

function toPosition(raw: BackendPortfolio, p: BackendPosition, now: Date): Position {
  const rate = rateOf(raw, p.currency, p.localSymbol ?? p.symbol);
  const kind = p.secType === "STK" ? "stock-or-etf" : p.secType === "OPT" ? "option" : "other";
  const option = kind === "option" && p.option ? optionDetails(p, p.option, now) : undefined;
  return {
    conid: p.conid,
    symbol: kind === "option" && p.option ? optionName(p.option) : kind === "stock-or-etf" ? p.symbol : (p.localSymbol || p.symbol),
    kind,
    quantity: p.quantity,
    currency: p.currency,
    marketPrice: p.marketPrice,
    priceIsPriorClose: p.marketData === "frozen" || p.marketData === "delayed-frozen",
    marketValue: p.marketValue,
    baseMarketValue: p.marketValue * rate,
    averagePrice: p.averagePrice,
    unrealizedPnl: p.unrealizedPnl,
    baseUnrealizedPnl: p.unrealizedPnl * rate,
    dailyPnl: p.dailyPnl,
    baseDailyPnl: p.dailyPnl === null ? null : p.dailyPnl * rate,
    ...(option ? { option } : {}),
    marketData: p.marketData,
    marketDataNote: p.marketDataNote,
  };
}

export function buildPortfolioFromBackend(raw: BackendPortfolio, now: Date): BackendPortfolioView {
  const { netLiquidation, cash, unrealizedPnl, dailyPnl } = raw.totals;
  if (raw.baseCurrency === null || netLiquidation === null) {
    throw new Error("IBKR has not sent the Account's values yet.");
  }
  const portfolio: Portfolio = {
    accountId: raw.accountId,
    baseCurrency: raw.baseCurrency,
    totals: {
      netLiquidation,
      cash: cash ?? 0,
      // IBKR leaves out the ledger's unrealized P&L when nothing is held.
      unrealizedPnl: unrealizedPnl ?? 0,
      dailyPnl,
    },
    cash: raw.cash
      .map((c) => {
        const rate = c.exchangeRate ?? rateOf(raw, c.currency, `${c.currency} cash`);
        return { currency: c.currency, balance: c.balance, exchangeRate: rate, baseValue: c.balance * rate };
      })
      .sort((a, b) => a.currency.localeCompare(b.currency)),
    positions: raw.positions
      .map((p) => toPosition(raw, p, now))
      .sort((a, b) => Math.abs(b.baseMarketValue) - Math.abs(a.baseMarketValue)),
    openOrders: (raw.openOrders ?? []).map((o) => ({
      orderId: o.permId,
      symbol: o.symbol,
      side: o.side,
      type: o.type,
      status: o.status,
      quantity: o.quantity,
      filled: o.filled,
      limitPrice: o.limitPrice,
      timeInForce: o.timeInForce,
    })),
    ...(raw.openOrders === null ? { openOrdersUnknown: true } : {}),
  };
  const stockTypes = new Map(
    raw.positions.filter((p) => p.secType === "STK").map((p) => [p.conid, p.stockType ?? "UNKNOWN"] as const),
  );
  return { portfolio, stockTypes, exchangeRates: { ...raw.exchangeRates, [portfolio.baseCurrency]: 1 } };
}

/** One sentence on the market data behind the Positions, or null when it is all live. */
export function marketDataSummary(positions: Position[]): string | null {
  const kinds = new Set(positions.map((p) => p.marketData));
  const delayed = kinds.has("delayed") || kinds.has("delayed-frozen");
  const frozen = kinds.has("frozen") || kinds.has("delayed-frozen");
  const missing = positions.filter((p) => p.option && p.option.delta === null).length;
  const parts: string[] = [];
  if (delayed) parts.push("Greeks use delayed market data (about 15 minutes), as the Account has no market data subscription for some Positions");
  if (frozen) parts.push("the market is closed, so Greeks are from the last close");
  if (missing > 0) parts.push(`IBKR has not reported Greeks for ${missing === 1 ? "1 Option" : `${missing} Options`}`);
  const notes = new Map<string, string[]>();
  for (const p of positions) if (p.marketDataNote) notes.set(p.marketDataNote, [...(notes.get(p.marketDataNote) ?? []), p.symbol]);
  for (const [note, symbols] of notes) parts.push(`IBKR says "${note.replace(/\.$/, "")}" for ${symbols.join(", ")}`);
  if (parts.length === 0) return null;
  const text = parts.join("; ");
  return `${text[0].toUpperCase()}${text.slice(1)}.`;
}
