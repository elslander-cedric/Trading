import { describe, expect, it } from "vitest";
import type { FlexDay } from "../flex/flex";
import { cashCategoryOf, cashMovementsCsv, executionsCsv } from "./transactions";

const day = (date: string, rest: Partial<FlexDay>): FlexDay => ({
  date,
  changeInNav: { currency: "EUR" },
  priorPeriodPositions: [],
  trades: [],
  cashTransactions: [],
  conversionRates: { USD: 0.9 },
  ...rest,
});

const days: FlexDay[] = [
  day("2024-03-01", {
    trades: [
      {
        assetCategory: "OPT", symbol: "MA    261218C00510000", underlyingSymbol: "MA", currency: "USD", fxRateToBase: "0.91",
        levelOfDetail: "EXECUTION", tradeDate: "20240301", dateTime: "20240301;153012", buySell: "SELL", quantity: "-1",
        tradePrice: "12.5", multiplier: "100", ibCommission: "-1.05", ibCommissionCurrency: "USD", fifoPnlRealized: "200",
        openCloseIndicator: "C", notes: "P", tradeID: "77",
      },
      { assetCategory: "OPT", symbol: "MA", levelOfDetail: "ORDER", fifoPnlRealized: "200" },
    ],
  }),
  day("2024-03-04", {
    trades: [
      {
        assetCategory: "STK", subCategory: "ETF", symbol: "VWCE", currency: "EUR", levelOfDetail: "EXECUTION", tradeDate: "20240304",
        buySell: "BUY", quantity: "3", tradePrice: "110.12", multiplier: "1", ibCommission: "-3", ibCommissionCurrency: "EUR",
        openCloseIndicator: "O",
      },
    ],
    cashTransactions: [
      { type: "Dividends", assetCategory: "STK", subCategory: "COMMON", symbol: "KO", currency: "USD", amount: "10", description: "KO CASH DIVIDEND" },
      { type: "Withholding Tax", assetCategory: "STK", symbol: "KO", currency: "USD", amount: "-1.5" },
      { type: "Deposits/Withdrawals", currency: "EUR", amount: "-500" },
    ],
  }),
  day("2025-01-02", { cashTransactions: [{ type: "Deposits/Withdrawals", currency: "EUR", amount: "1000" }] }),
];

const lines = (csv: string) => csv.replace(/^﻿/, "").trimEnd().split("\r\n");

describe("executionsCsv", () => {
  it("writes one row per Execution, skipping Order rows, with P&L in the Base Currency at the day's rate", () => {
    const [header, option, etf, ...rest] = lines(executionsCsv(days, { from: "2024-01-01", to: "2024-12-31" }, "standard"));
    expect(header).toBe(
      "Date,Time,Symbol,Underlying,Instrument Type,Asset category,Side,Open/Close,Quantity,Price,Multiplier,Currency,Commission,Commission currency,Realized P&L,Realized P&L EUR,Rate to EUR,Notes,Trade ID",
    );
    expect(option).toBe("2024-03-01,15:30:12,MA 261218C00510000,MA,Option,OPT,Sell,C,-1,12.5,100,USD,-1.05,USD,200,180,0.9,P,77");
    expect(etf).toBe("2024-03-04,,VWCE,,ETF,STK,Buy,O,3,110.12,1,EUR,-3,EUR,,,1,,");
    expect(rest).toEqual([]);
  });

  it("keeps only the days in the range", () => {
    expect(lines(executionsCsv(days, { from: "2024-03-02", to: "2024-03-31" }, "standard"))).toHaveLength(2);
    expect(lines(executionsCsv(days, { from: "2025-01-01", to: "2025-12-31" }, "standard"))).toHaveLength(1);
  });

  it("uses decimal commas for Excel on a Belgian system", () => {
    expect(lines(executionsCsv(days, { from: "2024-03-04", to: "2024-03-04" }, "excel-be"))[1]).toBe(
      "2024-03-04;;VWCE;;ETF;STK;Buy;O;3;110,12;1;EUR;-3;EUR;;;1;;",
    );
  });
});

describe("cashMovementsCsv", () => {
  it("writes every Cash Transaction with its category and Base Currency amount", () => {
    expect(lines(cashMovementsCsv(days, { from: "2024-01-01", to: "2025-12-31" }, "standard"))).toEqual([
      "Date,Category,Flex type,Symbol,Instrument Type,Description,Currency,Amount,Amount EUR,Rate to EUR",
      "2024-03-04,Dividend,Dividends,KO,Stock,KO CASH DIVIDEND,USD,10,9,0.9",
      "2024-03-04,Withholding tax,Withholding Tax,KO,Stock,,USD,-1.5,-1.35,0.9",
      "2024-03-04,Withdrawal,Deposits/Withdrawals,,,,EUR,-500,-500,1",
      "2025-01-02,Deposit,Deposits/Withdrawals,,,,EUR,1000,1000,1",
    ]);
  });
});

describe("cashCategoryOf", () => {
  it.each([
    ["Payment In Lieu Of Dividends", "Dividend"],
    ["871(m) Withholding", "Withholding tax"],
    ["Broker Interest Received", "Interest"],
    ["Broker Interest Paid", "Interest"],
    ["Bond Interest Received", "Interest"],
    ["Other Fees", "Fee"],
    ["Commission Adjustments", "Fee"],
    ["Price Adjustments", "Other"],
  ])("%s is %s", (type, category) => {
    expect(cashCategoryOf({ type, amount: "1" })).toBe(category);
  });
});
