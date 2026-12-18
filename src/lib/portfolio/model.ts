import {
  SnapshotField,
  type RawAccount,
  type RawLedger,
  type RawOrders,
  type RawPartitionedPnl,
  type RawPosition,
  type RawSnapshot,
} from "../ibkr/types";
import type { MarketDataKind } from "../backend/portfolio";

/** Pure translation from gateway responses into the Portfolio the app shows. */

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

export type PortfolioInput = {
  account: RawAccount;
  positions: RawPosition[];
  ledger: RawLedger;
  pnl: RawPartitionedPnl;
  snapshots: RawSnapshot[];
  orders: RawOrders;
  now: Date;
};

const FINISHED_ORDER_STATUSES = new Set(["Filled", "Cancelled", "Inactive", "ApiCancelled"]);

export function parseSnapshotNumber(
  raw: string | number | undefined,
): { value: number; isPriorClose: boolean } | null {
  if (raw === undefined || raw === "") return null;
  if (typeof raw === "number") return { value: raw, isPriorClose: false };
  const isPriorClose = raw.startsWith("C");
  const value = Number(raw.replace(/^C/, "").replace(/%$/, "").replace(/,/g, ""));
  return Number.isFinite(value) ? { value, isPriorClose } : null;
}

export function daysToExpiry(expiry: string, now: Date): number {
  const expiryUtc = Date.UTC(+expiry.slice(0, 4), +expiry.slice(4, 6) - 1, +expiry.slice(6, 8));
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((expiryUtc - todayUtc) / 86_400_000);
}

export function toIsoDate(expiry: string): string {
  return `${expiry.slice(0, 4)}-${expiry.slice(4, 6)}-${expiry.slice(6, 8)}`;
}

function snapshotValue(snapshot: RawSnapshot | undefined, field: string): number | null {
  return parseSnapshotNumber(snapshot?.[field])?.value ?? null;
}

function optionDetails(raw: RawPosition, snapshot: RawSnapshot | undefined, now: Date): OptionDetails {
  const multiplier = raw.multiplier ?? 100;
  const delta = snapshotValue(snapshot, SnapshotField.delta);
  return {
    underlying: raw.contractDesc.trim().split(/\s+/)[0],
    right: raw.putOrCall === "P" ? "put" : "call",
    strike: Number(raw.strike),
    expiry: toIsoDate(raw.expiry!),
    daysToExpiry: daysToExpiry(raw.expiry!, now),
    multiplier,
    delta,
    gamma: snapshotValue(snapshot, SnapshotField.gamma),
    theta: snapshotValue(snapshot, SnapshotField.theta),
    vega: snapshotValue(snapshot, SnapshotField.vega),
    impliedVolatility: snapshotValue(snapshot, SnapshotField.impliedVolatility),
    positionDelta: delta === null ? null : Math.round(delta * raw.position * multiplier * 100) / 100,
  };
}

/** Base Currency per unit of each currency, from the ledger. */
function exchangeRates(ledger: RawLedger): Map<string, number> {
  return new Map(
    Object.entries(ledger)
      .filter(([key]) => key !== "BASE")
      .map(([currency, entry]) => [currency, entry.exchangerate]),
  );
}

function toPosition(raw: RawPosition, snapshot: RawSnapshot | undefined, rates: Map<string, number>, now: Date): Position {
  // The gateway's baseMktValue/baseUnrealizedPnl repeat the local amounts unconverted,
  // so convert with the ledger's rate instead.
  const rate = rates.get(raw.currency);
  if (rate === undefined) {
    throw new Error(`No exchange rate for ${raw.currency} in the ledger; cannot value ${raw.contractDesc}.`);
  }
  const dailyPnl = snapshotValue(snapshot, SnapshotField.dailyPnl);
  const kind = raw.assetClass === "STK" ? "stock-or-etf" : raw.assetClass === "OPT" ? "option" : "other";
  return {
    conid: raw.conid,
    symbol: raw.contractDesc,
    kind,
    quantity: raw.position,
    currency: raw.currency,
    marketPrice: raw.mktPrice,
    priceIsPriorClose: parseSnapshotNumber(snapshot?.[SnapshotField.last])?.isPriorClose ?? false,
    marketValue: raw.mktValue,
    baseMarketValue: raw.mktValue * rate,
    averagePrice: raw.avgPrice,
    unrealizedPnl: raw.unrealizedPnl,
    baseUnrealizedPnl: raw.unrealizedPnl * rate,
    dailyPnl,
    baseDailyPnl: dailyPnl === null ? null : dailyPnl * rate,
    ...(kind === "option" && raw.expiry ? { option: optionDetails(raw, snapshot, now) } : {}),
  };
}

export function buildPortfolio(input: PortfolioInput): Portfolio {
  const snapshotsByConid = new Map(input.snapshots.map((s) => [Number(s.conid), s]));
  const baseLedger = input.ledger.BASE;
  const rates = exchangeRates(input.ledger);

  const dailyPnls = Object.values(input.pnl.upnl)
    .map((p) => p.dpl)
    .filter((v): v is number => typeof v === "number");

  return {
    accountId: input.account.id,
    baseCurrency: input.account.currency,
    totals: {
      netLiquidation: baseLedger?.netliquidationvalue ?? 0,
      cash: baseLedger?.cashbalance ?? 0,
      unrealizedPnl: baseLedger?.unrealizedpnl ?? 0,
      dailyPnl: dailyPnls.length ? dailyPnls.reduce((a, b) => a + b, 0) : null,
    },
    cash: Object.entries(input.ledger)
      .filter(([key, entry]) => key !== "BASE" && entry.cashbalance !== 0)
      .map(([currency, entry]) => ({
        currency,
        balance: entry.cashbalance,
        exchangeRate: entry.exchangerate,
        baseValue: entry.cashbalance * entry.exchangerate,
      }))
      .sort((a, b) => a.currency.localeCompare(b.currency)),
    positions: input.positions
      .map((raw) => toPosition(raw, snapshotsByConid.get(raw.conid), rates, input.now))
      .sort((a, b) => Math.abs(b.baseMarketValue) - Math.abs(a.baseMarketValue)),
    openOrders: (input.orders.orders ?? [])
      .filter((o) => !FINISHED_ORDER_STATUSES.has(o.status))
      .map((o) => ({
        orderId: o.orderId,
        symbol: o.ticker,
        side: o.side,
        type: o.orderType,
        status: o.status,
        quantity: o.totalSize,
        filled: o.filledQuantity,
        limitPrice: o.price === undefined || o.price === "" ? null : Number(o.price),
        timeInForce: o.timeInForce ?? null,
      })),
  };
}
