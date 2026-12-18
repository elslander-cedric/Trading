import type { MarketDataKind } from "../backend/portfolio";

/** The Portfolio the app shows, whatever loaded it (see from-backend.ts). Pure. */

export type OptionDetails = {
  /** The Underlying's symbol, e.g. "AAPL" for "AAPL JAN2027 270 C". */
  underlying: string;
  right: "call" | "put";
  strike: number;
  expiry: string; // ISO date
  daysToExpiry: number;
  multiplier: number;
  delta: number | null;
  gamma: number | null;
  theta: number | null;
  vega: number | null;
  impliedVolatility: number | null; // percent
  /** Share-equivalent exposure: delta × quantity × multiplier. */
  positionDelta: number | null;
};

export type Position = {
  conid: number;
  symbol: string;
  /** IBKR reports Stocks and ETFs alike as "STK". */
  kind: "stock-or-etf" | "option" | "other";
  quantity: number;
  currency: string;
  marketPrice: number;
  priceIsPriorClose: boolean;
  marketValue: number;
  baseMarketValue: number;
  averagePrice: number;
  unrealizedPnl: number;
  baseUnrealizedPnl: number;
  /** In the Position's own currency; null until IBKR reports it. */
  dailyPnl: number | null;
  baseDailyPnl: number | null;
  option?: OptionDetails;
  /** From IB Gateway only: the kind of market data behind the Greeks and market state. */
  marketData?: MarketDataKind | null;
  /** From IB Gateway only: IBKR's reason when there is no market data. */
  marketDataNote?: string | null;
};

export type CashBalance = {
  currency: string;
  balance: number;
  exchangeRate: number;
  baseValue: number;
};

export type OpenOrder = {
  orderId: number;
  symbol: string;
  side: string;
  type: string;
  status: string;
  quantity: number;
  filled: number;
  limitPrice: number | null;
  timeInForce: string | null;
};

export type Portfolio = {
  accountId: string;
  baseCurrency: string;
  totals: {
    netLiquidation: number;
    cash: number;
    unrealizedPnl: number;
    dailyPnl: number | null;
  };
  cash: CashBalance[];
  positions: Position[];
  openOrders: OpenOrder[];
  /** From IB Gateway only: true when IBKR did not list open orders in time, so the list is empty but unknown. */
  openOrdersUnknown?: boolean;
};

export function daysToExpiry(expiry: string, now: Date): number {
  const expiryUtc = Date.UTC(+expiry.slice(0, 4), +expiry.slice(4, 6) - 1, +expiry.slice(6, 8));
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((expiryUtc - todayUtc) / 86_400_000);
}

export function toIsoDate(expiry: string): string {
  return `${expiry.slice(0, 4)}-${expiry.slice(4, 6)}-${expiry.slice(6, 8)}`;
}
