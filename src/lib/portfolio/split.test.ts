import { describe, expect, it } from "vitest";
import type { Portfolio, Position } from "./model";
import { splitByType } from "./split";

const pos = (over: Partial<Position>): Position => ({
  conid: 1,
  symbol: "X",
  kind: "stock-or-etf",
  quantity: 1,
  currency: "EUR",
  marketPrice: 1,
  priceIsPriorClose: false,
  marketValue: 0,
  baseMarketValue: 0,
  averagePrice: 1,
  unrealizedPnl: 0,
  baseUnrealizedPnl: 0,
  dailyPnl: null,
  baseDailyPnl: null,
  ...over,
});

const opt = (conid: number, underlying: string, expiry: string, strike: number, right: "call" | "put", over: Partial<Position> = {}) =>
  pos({
    conid,
    kind: "option",
    symbol: `${underlying} ${expiry} ${strike} ${right}`,
    option: {
      underlying,
      right,
      strike,
      expiry,
      daysToExpiry: 30,
      multiplier: 100,
      delta: null,
      gamma: null,
      theta: null,
      vega: null,
      impliedVolatility: null,
      positionDelta: null,
    },
    ...over,
  });

const portfolio = (positions: Position[]): Portfolio => ({
  accountId: "U1",
  baseCurrency: "EUR",
  totals: { netLiquidation: 10000, cash: 2000, unrealizedPnl: 0, dailyPnl: null },
  cash: [],
  positions,
  openOrders: [],
});

const iwda = pos({ conid: 10, symbol: "IWDA", baseMarketValue: 4000, baseUnrealizedPnl: 400, baseDailyPnl: 20 });
const asml = pos({ conid: 11, symbol: "ASML", baseMarketValue: 3000, baseUnrealizedPnl: -100, baseDailyPnl: -30 });
const nvda = pos({ conid: 12, symbol: "NVDA", baseMarketValue: 1500, baseUnrealizedPnl: 50, baseDailyPnl: null });
const types = new Map([
  [10, "ETF"],
  [11, "COMMON"],
  [12, "COMMON"],
]);

describe("splitByType", () => {
  it("tells ETFs from Stocks with the secdef type", () => {
    const s = splitByType(portfolio([iwda, asml, nvda]), types);
    expect(s.etfs.map((p) => p.symbol)).toEqual(["IWDA"]);
    expect(s.stocks.map((p) => p.symbol)).toEqual(["ASML", "NVDA"]);
  });

  it("treats a Stock or ETF of unknown type as a Stock", () => {
    const s = splitByType(portfolio([pos({ conid: 99, symbol: "ZZZ" })]), new Map());
    expect(s.stocks.map((p) => p.symbol)).toEqual(["ZZZ"]);
  });

  it("always summarises ETF, Stock and Option, in that order, with each type's share of the Net Liquidation Value", () => {
    const s = splitByType(portfolio([iwda, asml, nvda]), types);
    expect(s.summaries.map((t) => [t.type, t.count, t.value, t.share])).toEqual([
      ["ETF", 1, 4000, 0.4],
      ["Stock", 2, 4500, 0.45],
      ["Option", 0, 0, 0],
    ]);
  });

  it("sums Unrealized P&L and the known Daily P&L per type, and has no Daily P&L when none is known", () => {
    const s = splitByType(portfolio([iwda, asml, nvda]), types);
    const stock = s.summaries[1];
    expect(stock.unrealizedPnl).toBe(-50);
    expect(stock.dailyPnl).toBe(-30);
    expect(s.summaries[2].dailyPnl).toBeNull();
  });

  it("shows cash as its own line, outside every type", () => {
    const s = splitByType(portfolio([iwda]), types);
    expect(s.cash).toEqual({ value: 2000, share: 0.2 });
  });

  it("groups Options by Underlying, with Legs ordered by expiry, strike and right", () => {
    const s = splitByType(
      portfolio([
        opt(1, "SPY", "2027-01-15", 500, "put", { baseMarketValue: -300, baseUnrealizedPnl: 50, baseDailyPnl: 5 }),
        opt(2, "AAPL", "2026-12-18", 250, "call", { baseMarketValue: 200, baseUnrealizedPnl: -20, baseDailyPnl: null }),
        opt(3, "SPY", "2027-01-15", 480, "put", { baseMarketValue: 150, baseUnrealizedPnl: -10, baseDailyPnl: -2 }),
        opt(4, "SPY", "2026-12-18", 520, "call", { baseMarketValue: -50, baseUnrealizedPnl: 5, baseDailyPnl: 1 }),
      ]),
      types,
    );
    expect(s.options.map((g) => g.underlying)).toEqual(["SPY", "AAPL"]);
    const spy = s.options[0];
    expect(spy.legs.map((l) => l.conid)).toEqual([4, 3, 1]);
    expect(spy.value).toBe(-200);
    expect(spy.unrealizedPnl).toBe(45);
    expect(spy.dailyPnl).toBe(4);
    expect(s.summaries[2]).toMatchObject({ type: "Option", count: 4, value: 0, unrealizedPnl: 25, dailyPnl: 4 });
  });

  it("keeps Positions of any other kind apart instead of mixing them into a type", () => {
    const bond = pos({ conid: 50, symbol: "BOND", kind: "other", baseMarketValue: 500 });
    const s = splitByType(portfolio([iwda, bond]), types);
    expect(s.other.map((p) => p.symbol)).toEqual(["BOND"]);
    expect(s.summaries.reduce((n, t) => n + t.count, 0)).toBe(1);
  });
});
