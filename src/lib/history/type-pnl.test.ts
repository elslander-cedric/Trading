import { describe, expect, it } from "vitest";
import type { FlexDay } from "../flex/flex";
import { cumulativeTypePnl, dayTypePnl, historyTypeOf } from "./type-pnl";

const day = (over: Partial<FlexDay>): FlexDay => ({
  date: "2026-04-15",
  changeInNav: { currency: "EUR", startingValue: "1000", endingValue: "1000" },
  priorPeriodPositions: [],
  trades: [],
  cashTransactions: [],
  conversionRates: { USD: 0.9 },
  ...over,
});

describe("historyTypeOf", () => {
  it("maps Flex asset categories to the comparison's types", () => {
    expect(historyTypeOf({ assetCategory: "STK", subCategory: "ETF" })).toBe("ETF");
    expect(historyTypeOf({ assetCategory: "STK", subCategory: "COMMON" })).toBe("Stock");
    expect(historyTypeOf({ assetCategory: "STK", subCategory: "ADR" })).toBe("Stock");
    expect(historyTypeOf({ assetCategory: "OPT", subCategory: "C" })).toBe("Option");
    expect(historyTypeOf({ assetCategory: "CFD", subCategory: "" })).toBe("CFD");
    expect(historyTypeOf({ assetCategory: "CASH" })).toBeNull();
  });
});

describe("dayTypePnl", () => {
  it("sums each position's prior-day MTM P&L in the Base Currency, per type", () => {
    const d = dayTypePnl(
      day({
        priorPeriodPositions: [
          { assetCategory: "STK", subCategory: "ETF", currency: "USD", fxRateToBase: "0.9", priorMtmPnl: "10" },
          { assetCategory: "STK", subCategory: "ETF", currency: "EUR", fxRateToBase: "1", priorMtmPnl: "5" },
          { assetCategory: "OPT", subCategory: "P", currency: "USD", fxRateToBase: "0.9", priorMtmPnl: "-20" },
        ],
        changeInNav: { currency: "EUR", startingValue: "1000", endingValue: "1000" },
      }),
    );
    expect(d.byType.ETF).toBeCloseTo(14);
    expect(d.byType.Option).toBeCloseTo(-18);
  });

  it("adds each trade's MTM P&L and subtracts its commission, converting a commission in another currency", () => {
    const d = dayTypePnl(
      day({
        trades: [
          { assetCategory: "STK", subCategory: "COMMON", currency: "USD", fxRateToBase: "0.9", mtmPnl: "-3", ibCommission: "-1", ibCommissionCurrency: "USD" },
          { assetCategory: "STK", subCategory: "COMMON", currency: "USD", fxRateToBase: "0.9", mtmPnl: "2", ibCommission: "-2", ibCommissionCurrency: "EUR" },
          { assetCategory: "CASH", currency: "USD", fxRateToBase: "0.9", mtmPnl: "4", ibCommission: "-1.7", ibCommissionCurrency: "USD" },
        ],
      }),
    );
    // (-3 - 1) × 0.9 + 2 × 0.9 - 2
    expect(d.byType.Stock).toBeCloseTo(-3.8);
  });

  it("works out a trade's MTM from its prices, because IBKR leaves it at 0 for CFDs", () => {
    const d = dayTypePnl(
      day({
        trades: [
          { assetCategory: "CFD", currency: "USD", fxRateToBase: "0.9", quantity: "250", tradePrice: "176.096", closePrice: "171.91", multiplier: "1", mtmPnl: "0" },
          { assetCategory: "CFD", currency: "USD", fxRateToBase: "0.9", quantity: "-250", tradePrice: "176.86", closePrice: "171.91", multiplier: "1", mtmPnl: "0" },
        ],
      }),
    );
    // Opened and closed the same day: the MTM equals the realized 191 USD.
    expect(d.byType.CFD).toBeCloseTo(191 * 0.9);
  });

  it("adds dividends net of withholding tax to the type that paid them", () => {
    const d = dayTypePnl(
      day({
        cashTransactions: [
          { type: "Dividends", assetCategory: "STK", subCategory: "ETF", currency: "EUR", fxRateToBase: "1", amount: "1.68" },
          { type: "Dividends", assetCategory: "STK", subCategory: "COMMON", currency: "USD", fxRateToBase: "0.9", amount: "10" },
          { type: "Withholding Tax", assetCategory: "STK", subCategory: "COMMON", currency: "USD", fxRateToBase: "0.9", amount: "-1.5" },
          { type: "Broker Interest Received", currency: "EUR", fxRateToBase: "1", amount: "3" },
          { type: "Payment In Lieu Of Dividends", assetCategory: "CFD", currency: "USD", fxRateToBase: "0.9", amount: "45" },
          { type: "871(m) Withholding", assetCategory: "CFD", currency: "USD", fxRateToBase: "0.9", amount: "-13.5" },
        ],
      }),
    );
    expect(d.byType.ETF).toBeCloseTo(1.68);
    expect(d.byType.Stock).toBeCloseTo(7.65);
    expect(d.byType.CFD).toBeCloseTo(28.35);
  });

  it("takes deposits and withdrawals out of the day's result, and puts what no type explains in Other", () => {
    const d = dayTypePnl(
      day({
        changeInNav: { currency: "EUR", startingValue: "1000", endingValue: "6010" },
        cashTransactions: [{ type: "Deposits/Withdrawals", currency: "EUR", fxRateToBase: "1", amount: "5000" }],
        priorPeriodPositions: [{ assetCategory: "STK", subCategory: "ETF", currency: "EUR", fxRateToBase: "1", priorMtmPnl: "7" }],
      }),
    );
    expect(d.deposits).toBe(5000);
    expect(d.total).toBeCloseTo(10);
    expect(d.other).toBeCloseTo(3);
    expect(d.nav).toBe(6010);
  });
});

describe("cumulativeTypePnl", () => {
  const days = [
    { date: "2025-12-31", byType: { ETF: 100, Stock: 0, Option: 0, CFD: 0 }, other: 0, total: 100, deposits: 0, nav: 1000 },
    { date: "2026-01-02", byType: { ETF: 10, Stock: -5, Option: 0, CFD: 0 }, other: 1, total: 6, deposits: 0, nav: 1006 },
    { date: "2026-01-05", byType: { ETF: 20, Stock: 5, Option: 0, CFD: 0 }, other: -1, total: 24, deposits: 500, nav: 1530 },
  ];

  it("accumulates each line from the start of the period", () => {
    const c = cumulativeTypePnl(days, "2026-01-01", "2026-12-31");
    expect(c.lines.find((l) => l.name === "ETF")!.points).toEqual([
      { date: "2026-01-02", value: 10 },
      { date: "2026-01-05", value: 30 },
    ]);
    expect(c.totals).toMatchObject({ ETF: 30, Stock: 0, Other: 0, total: 30 });
  });

  it("leaves out types with no activity in the period", () => {
    const c = cumulativeTypePnl(days, "2026-01-01", "2026-12-31");
    expect(c.lines.map((l) => l.name)).toEqual(["ETF", "Stock", "Other"]);
  });
});
