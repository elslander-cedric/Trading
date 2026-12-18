import { describe, expect, it } from "vitest";
import { closedTrades, tradeStats, type Execution } from "./closed-trades";

let n = 0;
const ex = (date: string, over: Partial<Execution["row"]>, rates: Record<string, number> = { USD: 0.9 }): Execution => ({
  date,
  rates,
  row: {
    ibExecID: `x${++n}.e.01.01`,
    dateTime: `${date.replaceAll("-", "")};100000`,
    currency: "USD",
    fxRateToBase: String(rates.USD ?? 1),
    multiplier: "1",
    ibCommission: "-1",
    ibCommissionCurrency: "USD",
    ...over,
  },
});

const stock = { assetCategory: "STK", subCategory: "COMMON", symbol: "LLY", conid: "1" };

describe("closedTrades", () => {
  it("makes one Closed Trade from a Position's start at zero to its return to zero, across additions and partial closes", () => {
    const trades = closedTrades([
      ex("2026-01-05", { ...stock, quantity: "10", tradePrice: "100", openCloseIndicator: "O" }),
      ex("2026-02-05", { ...stock, quantity: "-4", tradePrice: "110", openCloseIndicator: "C" }),
      ex("2026-03-05", { ...stock, quantity: "4", tradePrice: "105", openCloseIndicator: "O" }),
      ex("2026-04-05", { ...stock, quantity: "-10", tradePrice: "120", openCloseIndicator: "C" }),
    ]);
    expect(trades).toHaveLength(1);
    const t = trades[0];
    // -1000 + 440 - 420 + 1200 = 220, minus 4 commissions
    expect(t.pnlLocal).toBeCloseTo(216);
    expect(t.pnlBase).toBeCloseTo(216 * 0.9);
    expect(t).toMatchObject({ type: "Stock", symbol: "LLY", opened: "2026-01-05", closed: "2026-04-05", holdingDays: 90, openedBeforeHistory: false });
    // On the amount paid to open: 1000 + 420
    expect(t.tradeReturn).toBeCloseTo(216 / 1420);
  });

  it("keeps IBKR's Execution and order ids, to find the Trade Idea it came from", () => {
    const [t] = closedTrades([
      ex("2026-01-05", { ...stock, quantity: "10", tradePrice: "100", openCloseIndicator: "O", ibExecID: "a.b.01.01", ibOrderID: "77" }),
      ex("2026-02-05", { ...stock, quantity: "-10", tradePrice: "110", openCloseIndicator: "C", ibExecID: "c.d.01.01", ibOrderID: "78" }),
    ]);
    expect(t.execIds).toEqual(["a.b.01.01", "c.d.01.01"]);
    expect(t.orderIds).toEqual(["77", "78"]);
  });

  it("leaves a Position that is still open out", () => {
    expect(closedTrades([ex("2026-01-05", { ...stock, quantity: "10", tradePrice: "100", openCloseIndicator: "O" })])).toEqual([]);
  });

  it("converts a commission charged in another currency", () => {
    const [t] = closedTrades([
      ex("2026-01-05", { ...stock, quantity: "1", tradePrice: "100", ibCommission: "-0.9", ibCommissionCurrency: "EUR" }),
      ex("2026-01-06", { ...stock, quantity: "-1", tradePrice: "101", ibCommission: "-0.9", ibCommissionCurrency: "EUR" }),
    ]);
    // 0.9 EUR is 1 USD at 0.9
    expect(t.pnlLocal).toBeCloseTo(-1);
  });

  it("groups Legs opened together in one Combo into one Closed Trade, with its Trade Return on the Max Loss", () => {
    const leg = { assetCategory: "OPT", subCategory: "C", underlyingSymbol: "AMZN", expiry: "20260821", putCall: "C", multiplier: "100" };
    const trades = closedTrades([
      ex("2026-02-20", { ...leg, conid: "10", strike: "200", quantity: "1", tradePrice: "26.09", ibExecID: "00014247.699853fe.03.01", openCloseIndicator: "O", ibCommission: "0" }),
      ex("2026-02-20", { ...leg, conid: "11", strike: "210", quantity: "-1", tradePrice: "21.07", ibExecID: "00014247.699853fe.02.01", openCloseIndicator: "O", ibCommission: "0" }),
      ex("2026-07-31", { ...leg, conid: "10", strike: "200", quantity: "-1", tradePrice: "64.86", ibExecID: "aaaa.bbbb.03.01", openCloseIndicator: "C", ibCommission: "0" }),
      ex("2026-07-31", { ...leg, conid: "11", strike: "210", quantity: "1", tradePrice: "55.01", ibExecID: "aaaa.bbbb.02.01", openCloseIndicator: "C", ibCommission: "0" }),
    ]);
    expect(trades).toHaveLength(1);
    const t = trades[0];
    expect(t).toMatchObject({ type: "Option", legs: 2, symbol: "AMZN 21 Aug 2026 200/210 C" });
    // Debit 502, closed for a credit of 985
    expect(t.pnlLocal).toBeCloseTo(483);
    // A debit spread can lose at most its debit
    expect(t.tradeReturn).toBeCloseTo(483 / 502);
  });

  it("measures a sold single Option on the premium received, and counts its expiry as the close", () => {
    const put = { assetCategory: "OPT", subCategory: "P", underlyingSymbol: "SPY", conid: "20", expiry: "20261218", putCall: "P", strike: "500", multiplier: "100" };
    const [t] = closedTrades([
      ex("2026-11-02", { ...put, quantity: "-1", tradePrice: "3", openCloseIndicator: "O", ibCommission: "0" }),
      ex("2026-12-18", { ...put, quantity: "1", tradePrice: "0", openCloseIndicator: "C", notes: "Ep", ibCommission: "0" }),
    ]);
    expect(t.pnlLocal).toBeCloseTo(300);
    expect(t.tradeReturn).toBeCloseTo(1);
    expect(t.closed).toBe("2026-12-18");
    expect(t.endedBy).toBe("expiry");
  });

  it("measures a bought single Option on the premium paid", () => {
    const call = { assetCategory: "OPT", subCategory: "C", underlyingSymbol: "AAPL", conid: "21", expiry: "20271217", putCall: "C", strike: "355", multiplier: "100" };
    const [t] = closedTrades([
      ex("2026-11-16", { ...call, quantity: "1", tradePrice: "48.75", ibCommission: "0" }),
      ex("2026-11-17", { ...call, quantity: "-1", tradePrice: "46.07", ibCommission: "0" }),
    ]);
    expect(t.tradeReturn).toBeCloseTo(-268 / 4875);
  });

  it("closes an assigned Option at its intrinsic value and starts the Stock at that day's market price", () => {
    const put = { assetCategory: "OPT", subCategory: "P", underlyingSymbol: "LLY", conid: "30", expiry: "20261218", putCall: "P", strike: "100", multiplier: "100" };
    const trades = closedTrades([
      ex("2026-11-02", { ...put, quantity: "-1", tradePrice: "4", openCloseIndicator: "O", ibCommission: "0" }),
      // IBKR books the Option at 0 and the shares at the strike
      ex("2026-12-18", { ...put, quantity: "1", tradePrice: "0", openCloseIndicator: "C", notes: "A", ibCommission: "0" }),
      ex("2026-12-18", { ...stock, quantity: "100", tradePrice: "100", closePrice: "97", openCloseIndicator: "O", notes: "A", ibCommission: "0" }),
      ex("2026-12-21", { ...stock, quantity: "-100", tradePrice: "99", openCloseIndicator: "C", ibCommission: "0" }),
    ]);
    const option = trades.find((t) => t.type === "Option")!;
    const shares = trades.find((t) => t.type === "Stock")!;
    // Premium 400 minus intrinsic value (100 - 97) × 100
    expect(option.pnlLocal).toBeCloseTo(100);
    expect(option.endedBy).toBe("assignment");
    // Bought at the market price of 97, not the strike
    expect(shares.pnlLocal).toBeCloseTo(200);
    // Together the same as IBKR's books: 400 - 100 × 100 + 9900
    expect(option.pnlLocal + shares.pnlLocal).toBeCloseTo(300);
  });

  it("uses IBKR's realized P&L for a Position opened before the history, which has no known opening", () => {
    const [t] = closedTrades([
      ex("2023-03-14", { assetCategory: "CFD", symbol: "EQNRn", conid: "40", quantity: "-50", tradePrice: "30", openCloseIndicator: "C", fifoPnlRealized: "-120" }),
    ]);
    expect(t).toMatchObject({ type: "CFD", symbol: "EQNR", openedBeforeHistory: true, opened: null, holdingDays: null, tradeReturn: null });
    expect(t.pnlLocal).toBe(-120);
  });

  it("splits an execution that takes a Position through zero into a close and a new opening", () => {
    const trades = closedTrades([
      ex("2026-01-05", { ...stock, quantity: "10", tradePrice: "100", ibCommission: "0" }),
      ex("2026-01-06", { ...stock, quantity: "-15", tradePrice: "110", ibCommission: "0" }),
      ex("2026-01-07", { ...stock, quantity: "5", tradePrice: "100", ibCommission: "0" }),
    ]);
    // Newest first: the short opened on the 6th, then the long it closed
    expect(trades.map((t) => [t.opened, Math.round(t.pnlLocal)])).toEqual([
      ["2026-01-06", 50],
      ["2026-01-05", 100],
    ]);
  });

  it("ignores currency conversions", () => {
    expect(closedTrades([ex("2026-01-05", { assetCategory: "CASH", symbol: "EUR.USD", quantity: "100", tradePrice: "1.1" })])).toEqual([]);
  });
});

describe("tradeStats", () => {
  const t = (type: "ETF" | "Stock" | "Option" | "CFD", pnlBase: number, closed = "2026-05-01") =>
    ({ type, pnlBase, closed }) as Parameters<typeof tradeStats>[0][number];

  it("counts Closed Trades per type with Win Rate, average win and average loss, by the date they closed", () => {
    const s = tradeStats([t("Option", 300), t("Option", -100), t("Option", 100), t("Stock", -50), t("Option", 999, "2025-12-31")], "2026-01-01", "2026-12-31");
    expect(s.find((x) => x.type === "Option")).toEqual({ type: "Option", count: 3, wins: 2, winRate: 2 / 3, averageWin: 200, averageLoss: -100, total: 300 });
    expect(s.find((x) => x.type === "Stock")).toMatchObject({ count: 1, wins: 0, winRate: 0, averageWin: null, averageLoss: -50 });
    expect(s.map((x) => x.type)).toEqual(["Stock", "Option"]);
  });
});
