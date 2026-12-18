import { describe, expect, it } from "vitest";
import type { BackendPortfolio, BackendPosition } from "../backend/portfolio";
import { buildPortfolioFromBackend, marketDataSummary, optionName } from "./from-backend";
import { splitByType } from "./split";

const NOW = new Date("2026-12-18T10:00:00Z");

const stock = (over: Partial<BackendPosition> = {}): BackendPosition => ({
  conid: 756733,
  symbol: "SPY",
  localSymbol: "SPY",
  secType: "STK",
  stockType: "ETF",
  currency: "USD",
  exchange: "ARCA",
  quantity: 10,
  marketPrice: 600,
  marketValue: 6000,
  averagePrice: 550,
  multiplier: 1,
  unrealizedPnl: 500,
  dailyPnl: 20,
  option: null,
  marketData: "live",
  marketDataNote: null,
  ...over,
});

const option = (over: Partial<BackendPosition> = {}): BackendPosition => ({
  ...stock(),
  conid: 42,
  symbol: "AAPL",
  localSymbol: "AAPL  270115C00250000",
  secType: "OPT",
  stockType: null,
  quantity: -2,
  marketPrice: 5,
  marketValue: -1000,
  averagePrice: 6,
  multiplier: 100,
  unrealizedPnl: 200,
  dailyPnl: null,
  option: { underlying: "AAPL", expiry: "20270115", right: "C", strike: 250, delta: 0.45, gamma: 0.01, theta: -0.05, vega: 0.2, impliedVolatility: 0.2834 },
  ...over,
});

/** Shaped like the paper account's reply on 2026-12-18, with Positions added. */
const raw = (over: Partial<BackendPortfolio> = {}): BackendPortfolio => ({
  accountId: "DUR401751",
  baseCurrency: "EUR",
  updatedAt: "13:52",
  totals: { netLiquidation: 1000934.48, cash: 1000053.22, unrealizedPnl: 700, dailyPnl: 12.5, buyingPower: 6672896.53, availableFunds: 1000934.48 },
  exchangeRates: { EUR: 1, USD: 0.9 },
  cash: [
    { currency: "USD", balance: -100, exchangeRate: 0.9 },
    { currency: "EUR", balance: 1000143.22, exchangeRate: 1 },
  ],
  positions: [option(), stock(), stock({ conid: 1, symbol: "ASML", currency: "EUR", stockType: "COMMON", marketValue: 7000, dailyPnl: null })],
  openOrders: [],
  ...over,
});

describe("buildPortfolioFromBackend", () => {
  it("passes on the exchange rates, with the Base Currency at 1 even when IBKR leaves it out", () => {
    expect(buildPortfolioFromBackend(raw({ exchangeRates: { USD: 0.9 }, positions: [stock()], cash: [] }), NOW).exchangeRates).toEqual({ USD: 0.9, EUR: 1 });
  });

  it("keeps the totals and converts cash to the Base Currency", () => {
    const { portfolio } = buildPortfolioFromBackend(raw(), NOW);
    expect(portfolio.baseCurrency).toBe("EUR");
    expect(portfolio.totals).toEqual({ netLiquidation: 1000934.48, cash: 1000053.22, unrealizedPnl: 700, dailyPnl: 12.5 });
    expect(portfolio.cash.map((c) => [c.currency, c.baseValue])).toEqual([
      ["EUR", 1000143.22],
      ["USD", -90],
    ]);
  });

  it("converts Positions with IBKR's rates and sorts them by size", () => {
    const { portfolio } = buildPortfolioFromBackend(raw(), NOW);
    expect(portfolio.positions.map((p) => p.symbol)).toEqual(["ASML", "SPY", "AAPL JAN2027 250 C"]);
    const spy = portfolio.positions[1];
    expect(spy).toMatchObject({ kind: "stock-or-etf", baseMarketValue: 5400, baseUnrealizedPnl: 450, baseDailyPnl: 18, priceIsPriorClose: false });
    expect(portfolio.positions[0].baseDailyPnl).toBeNull();
  });

  it("gives Options their details, with IV in percent and the share-equivalent delta", () => {
    const opt = buildPortfolioFromBackend(raw(), NOW).portfolio.positions[2];
    expect(opt.option).toEqual({
      underlying: "AAPL",
      right: "call",
      strike: 250,
      expiry: "2027-01-15",
      daysToExpiry: 28,
      multiplier: 100,
      delta: 0.45,
      gamma: 0.01,
      theta: -0.05,
      vega: 0.2,
      impliedVolatility: 28.34,
      positionDelta: -90,
    });
  });

  it("tells ETFs from Stocks by IBKR's stock type", () => {
    const { portfolio, stockTypes } = buildPortfolioFromBackend(raw(), NOW);
    const split = splitByType(portfolio, stockTypes);
    expect(split.etfs.map((p) => p.symbol)).toEqual(["SPY"]);
    expect(split.stocks.map((p) => p.symbol)).toEqual(["ASML"]);
    expect(split.options.map((g) => g.underlying)).toEqual(["AAPL"]);
  });

  it("flags frozen prices as the last close, and open orders IBKR did not list", () => {
    const { portfolio } = buildPortfolioFromBackend(raw({ positions: [stock({ marketData: "delayed-frozen" })], openOrders: null }), NOW);
    expect(portfolio.positions[0].priceIsPriorClose).toBe(true);
    expect(portfolio.openOrdersUnknown).toBe(true);
    expect(portfolio.openOrders).toEqual([]);
  });

  it("refuses to value a Position without an exchange rate, or an Account IBKR has not reported", () => {
    expect(() => buildPortfolioFromBackend(raw({ positions: [stock({ currency: "GBP" })] }), NOW)).toThrow(/GBP/);
    expect(() => buildPortfolioFromBackend(raw({ baseCurrency: null }), NOW)).toThrow(/not sent/);
  });
});

describe("optionName", () => {
  it("names Options as the Client Portal gateway did", () => {
    expect(optionName({ underlying: "AAPL", expiry: "20270108", right: "P", strike: 2.5, delta: null, gamma: null, theta: null, vega: null, impliedVolatility: null })).toBe(
      "AAPL JAN2027 2.5 P",
    );
  });
});

describe("marketDataSummary", () => {
  it("says nothing when all data is live", () => {
    expect(marketDataSummary(buildPortfolioFromBackend(raw(), NOW).portfolio.positions)).toBeNull();
  });

  it("says when data is delayed, and which Options lack Greeks and why", () => {
    const positions = buildPortfolioFromBackend(
      raw({
        positions: [
          stock({ marketData: "delayed" }),
          option({ marketData: null, marketDataNote: "Requested market data is not subscribed.", option: { ...option().option!, delta: null } }),
        ],
      }),
      NOW,
    ).portfolio.positions;
    expect(marketDataSummary(positions)).toBe(
      'Greeks use delayed market data (about 15 minutes), as the Account has no market data subscription for some Positions; IBKR has not reported Greeks for 1 Option; IBKR says "Requested market data is not subscribed" for AAPL JAN2027 250 C.',
    );
  });
});
