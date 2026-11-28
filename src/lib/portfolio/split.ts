import type { Portfolio, Position } from "./model";

/** The Portfolio split by Instrument Type: the Positions tab's split view. Pure. */

export type InstrumentType = "ETF" | "Stock" | "Option";

export type TypeSummary = {
  type: InstrumentType;
  count: number;
  /** In the Base Currency. Negative for Options sold, as they are a liability. */
  value: number;
  /** Fraction of the Net Liquidation Value. */
  share: number;
  /** Sum of the Daily P&L IBKR has reported, in the Base Currency; null when none is known. */
  dailyPnl: number | null;
  unrealizedPnl: number;
};

export type UnderlyingGroup = {
  underlying: string;
  legs: Position[];
  value: number;
  dailyPnl: number | null;
  unrealizedPnl: number;
};

export type Split = {
  summaries: TypeSummary[];
  etfs: Position[];
  stocks: Position[];
  options: UnderlyingGroup[];
  /** Positions that are no Stock, ETF or Option, such as bonds. Shown apart. */
  other: Position[];
  cash: { value: number; share: number };
};

type Totals = { value: number; dailyPnl: number | null; unrealizedPnl: number };

/** The sum of the values that are known; null when none is. */
export function sumKnown(values: (number | null)[]): number | null {
  const known = values.filter((v): v is number => v !== null);
  return known.length ? known.reduce((a, b) => a + b, 0) : null;
}

/** Value, Daily P&L and Unrealized P&L of some Positions, in the Base Currency. */
export function totals(positions: Position[]): Totals {
  return {
    value: positions.reduce((n, p) => n + p.baseMarketValue, 0),
    dailyPnl: sumKnown(positions.map((p) => p.baseDailyPnl)),
    unrealizedPnl: positions.reduce((n, p) => n + p.baseUnrealizedPnl, 0),
  };
}

const RIGHT_ORDER = { call: 0, put: 1 } as const;

function byLeg(a: Position, b: Position): number {
  const x = a.option!;
  const y = b.option!;
  return x.expiry.localeCompare(y.expiry) || x.strike - y.strike || RIGHT_ORDER[x.right] - RIGHT_ORDER[y.right];
}

function groupByUnderlying(options: Position[]): UnderlyingGroup[] {
  const groups = new Map<string, Position[]>();
  for (const p of options) {
    const key = p.option?.underlying ?? p.symbol;
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  return [...groups.entries()]
    .map(([underlying, legs]) => ({ underlying, legs: legs.sort(byLeg), ...totals(legs) }))
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
}

/** `secdefTypes` maps a conid to IBKR's secdef type ("ETF", "COMMON", ...). Anything not "ETF" is a Stock. */
export function splitByType(portfolio: Portfolio, secdefTypes: Map<number, string>): Split {
  const shares = portfolio.positions.filter((p) => p.kind === "stock-or-etf");
  const etfs = shares.filter((p) => secdefTypes.get(p.conid) === "ETF");
  const stocks = shares.filter((p) => secdefTypes.get(p.conid) !== "ETF");
  const options = portfolio.positions.filter((p) => p.kind === "option");
  const nlv = portfolio.totals.netLiquidation;
  const share = (value: number) => (nlv ? value / nlv : 0);

  const summary = (type: InstrumentType, positions: Position[]): TypeSummary => {
    const t = totals(positions);
    return { type, count: positions.length, ...t, share: share(t.value) };
  };

  return {
    summaries: [summary("ETF", etfs), summary("Stock", stocks), summary("Option", options)],
    etfs,
    stocks,
    options: groupByUnderlying(options),
    other: portfolio.positions.filter((p) => p.kind === "other"),
    cash: { value: portfolio.totals.cash, share: share(portfolio.totals.cash) },
  };
}
