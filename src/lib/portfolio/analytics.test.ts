import { describe, expect, it } from "vitest";
import type { BackendPortfolio, BackendPosition } from "../backend/portfolio";
import {
  FUNDS,
  UNCLASSIFIED,
  buildAllocation,
  buildPerformance,
  dailyReturn,
  holdingsOf,
  liveDay,
  monthlyReturns,
  moneyWeighted,
  sameAccount,
  sectorOf,
  timeWeighted,
  yearBefore,
  type Classification,
  type NavDay,
} from "./analytics";

const day = (date: string, start: number, end: number, deposits = 0): NavDay => ({ date, start, end, deposits });

describe("dailyReturn", () => {
  it("is the change in value when nothing is deposited", () => {
    expect(dailyReturn(day("2026-01-02", 100, 103))).toBeCloseTo(0.03, 12);
  });

  it("counts a deposit from the start of its day, as IBKR does", () => {
    // 2025-12-22 on the Account: Flex reports twr -0.324520265 %.
    expect(dailyReturn(day("2025-12-22", 393.182614075, 5375.680643558, 5000))).toBeCloseTo(-0.00324520265, 11);
  });

  it("is 0 while the Account is empty", () => {
    expect(dailyReturn(day("2022-01-03", 0, 0))).toBe(0);
  });
});

describe("timeWeighted", () => {
  it("chains daily returns, so a deposit is not a gain", () => {
    // +10 %, then 110 is deposited, then −10 %: (1.1 × 0.9) − 1 = −1 %.
    const points = timeWeighted([day("2026-01-01", 100, 110), day("2026-01-02", 110, 198, 110)]);
    expect(points.map((p) => p.accountValue)).toEqual([110, 198]);
    expect(points[0].cumulativeReturn).toBeCloseTo(0.1, 12);
    expect(points[1].cumulativeReturn).toBeCloseTo(-0.01, 12);
  });

  it("matches PortfolioAnalyst's cumulative returns on the Account's first days", () => {
    // PortfolioAnalyst, 1Y from 2025-12-18: 0.00416586, 0.01167699, 0.00839389.
    const points = timeWeighted([
      day("2025-12-18", 388.64441814, 390.263456985),
      day("2025-12-19", 390.263456985, 393.182614075),
      day("2025-12-22", 393.182614075, 5375.680643558, 5000),
    ]);
    expect(points.map((p) => Number(p.cumulativeReturn.toFixed(8)))).toEqual([0.00416586, 0.01167699, 0.00839389]);
  });
});

describe("monthlyReturns", () => {
  it("links each month to the end of the month before", () => {
    const months = monthlyReturns([
      { date: "2026-01-30", accountValue: 0, cumulativeReturn: 0.1 },
      { date: "2026-02-02", accountValue: 0, cumulativeReturn: 0.21 },
      { date: "2026-02-27", accountValue: 0, cumulativeReturn: 0.32 },
      { date: "2026-03-02", accountValue: 0, cumulativeReturn: 0.188 },
    ]);
    expect(months.map((m) => m.month)).toEqual(["2026-01", "2026-02", "2026-03"]);
    expect(months[0].return).toBeCloseTo(0.1, 12);
    expect(months[1].return).toBeCloseTo(0.2, 12); // 1.32 / 1.1
    expect(months[2].return).toBeCloseTo(-0.1, 12); // 1.188 / 1.32
  });
});

describe("moneyWeighted", () => {
  it("equals the Time-weighted Return without deposits", () => {
    expect(moneyWeighted([day("2026-01-01", 100, 105), day("2026-01-02", 105, 99)])).toBeCloseTo(-0.01, 10);
  });

  it("weighs a deposit by how long it was invested", () => {
    // 100 for two days and 110 for the second: 100x² + 110x = 198, x = (−110 + √91300) / 200.
    const x = (-110 + Math.sqrt(91_300)) / 200;
    const mwr = moneyWeighted([day("2026-01-01", 100, 110), day("2026-01-02", 110, 198, 110)]);
    expect(mwr).toBeCloseTo(x * x - 1, 10); // −7.69 %, worse than the −1 % TWR: more money was in for the loss
  });

  it("counts calendar days, including days without a statement", () => {
    // 100 grows 21 % over Friday to Monday: 4 days, so 1.21 = (1 + r)^4.
    const mwr = moneyWeighted([day("2026-01-02", 100, 110), day("2026-01-05", 110, 121)]);
    expect(mwr).toBeCloseTo(0.21, 10);
  });

  it("handles a withdrawal", () => {
    // 100 for two days, 50 taken out at the start of the second: 100x² − 50x = 60.5, x = (50 + √26700) / 200.
    const x = (50 + Math.sqrt(26_700)) / 200;
    expect(moneyWeighted([day("2026-01-01", 100, 110), day("2026-01-02", 110, 60.5, -50)])).toBeCloseTo(x * x - 1, 10);
  });

  it("is null with no money in", () => {
    expect(moneyWeighted([day("2026-01-01", 0, 0)])).toBeNull();
    expect(moneyWeighted([])).toBeNull();
  });
});

describe("buildPerformance", () => {
  const days = [
    day("2025-12-31", 90, 100),
    day("2026-01-02", 100, 110),
    day("2026-01-05", 110, 198, 110),
    day("2026-02-02", 198, 207.9),
  ];

  it("measures only the days in the period", () => {
    const p = buildPerformance(days, "2026-01-01", "2026-12-31", "EUR")!;
    expect(p.from).toBe("2026-01-02");
    expect(p.to).toBe("2026-02-02");
    expect(p.points.map((x) => x.date)).toEqual(["2026-01-02", "2026-01-05", "2026-02-02"]);
    expect(p.timeWeighted).toBeCloseTo(1.1 * 0.9 * 1.05 - 1, 12);
    expect(p.monthly.map((m) => m.month)).toEqual(["2026-01", "2026-02"]);
    expect(p.monthly[1].return).toBeCloseTo(0.05, 12);
    expect(p.moneyWeighted).not.toBeNull();
  });

  it("is null when the history has no day in the period", () => {
    expect(buildPerformance(days, "2027-01-01", "2027-12-31", "EUR")).toBeNull();
  });
});

describe("liveDay", () => {
  const history = [day("2026-12-17", 100, 102)];

  it("adds today from the live value, starting at the last close", () => {
    expect(liveDay(history, "2026-12-18", 103)).toEqual(day("2026-12-18", 102, 103));
  });

  it("adds nothing when the history already has today", () => {
    expect(liveDay(history, "2026-12-17", 103)).toBeNull();
    expect(liveDay([], "2026-12-18", 103)).toBeNull();
  });
});

describe("sameAccount", () => {
  it("adds IB Gateway's value only for the Account the Flex history is for", () => {
    expect(sameAccount("U7796083", "U7796083")).toBe("same");
    expect(sameAccount("U7796083", "DUR401751")).toBe("other"); // the Paper Account
    expect(sameAccount(null, "U7796083")).toBe("unknown");
  });
});

describe("yearBefore", () => {
  it("is the same date a year earlier", () => {
    expect(yearBefore("2026-12-18")).toBe("2025-12-18");
  });
});

const position = (over: Partial<BackendPosition>): BackendPosition => ({
  conid: 1,
  symbol: "ASML",
  localSymbol: null,
  secType: "STK",
  stockType: "COMMON",
  currency: "EUR",
  exchange: "AEB",
  quantity: 1,
  marketPrice: 0,
  marketValue: 0,
  averagePrice: 0,
  multiplier: 1,
  unrealizedPnl: 0,
  dailyPnl: null,
  option: null,
  marketData: null,
  marketDataNote: null,
  ...over,
});

const portfolio = (positions: BackendPosition[]): BackendPortfolio => ({
  accountId: "U1",
  baseCurrency: "EUR",
  updatedAt: null,
  totals: { netLiquidation: 1000, cash: 100, unrealizedPnl: null, dailyPnl: null, buyingPower: null, availableFunds: null },
  exchangeRates: { EUR: 1, USD: 0.9 },
  cash: [],
  positions,
  openOrders: [],
});

describe("sectorOf", () => {
  it("is not classified when IBKR has no industry for the contract or its Underlying", () => {
    expect(sectorOf(7, "Stock", new Map())).toBe(UNCLASSIFIED);
    expect(sectorOf(7, "CFD", new Map([[7, { industry: null, category: null, underConId: 8 }]]))).toBe(UNCLASSIFIED);
  });
});

describe("holdingsOf", () => {
  it("values each Position in the Base Currency, with its Instrument Type and IBKR's industry", () => {
    const raw = portfolio([
      position({ conid: 1, marketValue: 400 }),
      position({ conid: 2, symbol: "IWDA", stockType: "ETF", marketValue: 300 }),
      position({ conid: 3, symbol: "NVDA", currency: "USD", marketValue: 100 }),
      position({ conid: 4, secType: "OPT", currency: "USD", marketValue: -50 }),
      position({ conid: 5, secType: "CFD", marketValue: 10 }),
    ]);
    const classes = new Map<number, Classification>([
      [1, { industry: "Technology", category: "Semiconductors", underConId: null }],
      [2, { industry: null, category: null, underConId: null }],
      [3, { industry: "Technology", category: "Semiconductors", underConId: null }],
      [4, { industry: "Technology", category: null, underConId: 3 }],
      [5, { industry: null, category: null, underConId: 50 }],
      [50, { industry: "Communications", category: "Internet", underConId: null }],
    ]);
    expect(holdingsOf(raw, classes)).toEqual([
      { type: "Stock", sector: "Technology", currency: "EUR", value: 400 },
      { type: "ETF", sector: FUNDS, currency: "EUR", value: 300 },
      { type: "Stock", sector: "Technology", currency: "USD", value: 90 },
      { type: "Option", sector: "Technology", currency: "USD", value: -45 },
      { type: "CFD", sector: "Communications", currency: "EUR", value: 10 },
    ]);
  });

  it("refuses to guess a missing exchange rate", () => {
    expect(() => holdingsOf(portfolio([position({ currency: "GBP" })]), new Map())).toThrow(/GBP/);
  });
});

describe("buildAllocation", () => {
  const holdings = [
    { type: "Stock", sector: "Technology", currency: "USD", value: 500 },
    { type: "ETF", sector: "Funds", currency: "EUR", value: 300 },
    { type: "Option", sector: "Technology", currency: "USD", value: -50 },
  ];
  const cash = [
    { currency: "EUR", baseValue: 200 },
    { currency: "USD", baseValue: 50 },
  ];

  it("splits the Account by Instrument Type, sector and currency, each adding up to the whole", () => {
    const allocation = buildAllocation(holdings, cash, 1000);
    expect(allocation.map((d) => d.dimension)).toEqual(["Instrument type", "Sector", "Currency"]);
    expect(allocation[0].slices).toEqual([
      { name: "Stock", weight: 0.5 },
      { name: "ETF", weight: 0.3 },
      { name: "Cash", weight: 0.25 },
      { name: "Option", weight: -0.05 },
    ]);
    expect(allocation[1].slices).toEqual([
      { name: "Technology", weight: 0.45 },
      { name: "Funds", weight: 0.3 },
      { name: "Cash", weight: 0.25 },
    ]);
    expect(allocation[2].slices).toEqual([
      { name: "EUR", weight: 0.5 },
      { name: "USD", weight: 0.5 },
    ]);
  });

  it("shows only cash for an Account without Positions", () => {
    const allocation = buildAllocation([], [{ currency: "EUR", baseValue: 1000 }], 1000);
    expect(allocation[0].slices).toEqual([{ name: "Cash", weight: 1 }]);
  });

  it("is empty when the Account has no value", () => {
    expect(buildAllocation([], [], 0)).toEqual([]);
  });
});
