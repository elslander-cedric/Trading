import { describe, expect, it } from "vitest";
import { trimDay } from "./trim";
import { dayTypePnl } from "./type-pnl";
import type { FlexDay } from "../flex/flex";

const day: FlexDay = {
  date: "2026-04-15",
  changeInNav: { currency: "EUR", startingValue: "1000", endingValue: "1012", twr: "1.2", accountId: "U1", mtm: "0" },
  priorPeriodPositions: [{ assetCategory: "STK", subCategory: "ETF", currency: "USD", fxRateToBase: "0.9", priorMtmPnl: "10", isin: "IE00", figi: "" }],
  trades: [{ assetCategory: "STK", subCategory: "COMMON", currency: "EUR", quantity: "1", tradePrice: "10", closePrice: "12", ibCommission: "-1", ibCommissionCurrency: "EUR", accountId: "U1" }],
  cashTransactions: [{ type: "Dividends", assetCategory: "STK", subCategory: "ETF", currency: "EUR", amount: "2", accountId: "U1" }],
  conversionRates: { USD: 0.9 },
};

describe("trimDay", () => {
  it("drops fields the app never reads, such as the account ID", () => {
    const t = trimDay(day);
    expect(t.changeInNav).toEqual({ currency: "EUR", startingValue: "1000", endingValue: "1012", twr: "1.2" });
    expect(t.trades[0].accountId).toBeUndefined();
    expect(t.priorPeriodPositions[0].isin).toBeUndefined();
  });

  it("keeps what the Year Statement reads", () => {
    const t = trimDay({
      ...day,
      trades: [{ ...day.trades[0], taxes: "-0.5" }],
      cashTransactions: [{ ...day.cashTransactions[0], description: "X - US Tax", issuerCountryCode: "US" }],
      transactionTaxes: [{ taxDescription: "Belgian Transaction Tax", taxAmount: "-1", date: "20260415", accountId: "U1" }],
    });
    expect(t.trades[0].taxes).toBe("-0.5");
    expect(t.cashTransactions[0]).toMatchObject({ description: "X - US Tax", issuerCountryCode: "US" });
    expect(t.transactionTaxes).toEqual([{ taxDescription: "Belgian Transaction Tax", taxAmount: "-1", date: "20260415" }]);
  });

  it("keeps everything the Type P&L needs", () => {
    expect(dayTypePnl(trimDay(day))).toEqual(dayTypePnl(day));
  });
});
