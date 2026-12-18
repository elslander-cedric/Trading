import { describe, expect, it } from "vitest";
import type { FlexDay } from "../flex/flex";
import { statementYears, yearStatement, yearStatementCsv } from "./year-statement";

const day = (date: string, rows: Partial<Pick<FlexDay, "trades" | "cashTransactions" | "transactionTaxes">>): FlexDay => ({
  date,
  changeInNav: { currency: "EUR", startingValue: "0", endingValue: "0" },
  priorPeriodPositions: [],
  trades: [],
  cashTransactions: [],
  conversionRates: { USD: 0.9 },
  ...rows,
});

const days: FlexDay[] = [
  day("2023-06-13", {
    cashTransactions: [
      { type: "Dividends", symbol: "LLY", assetCategory: "STK", currency: "USD", fxRateToBase: "0.9", amount: "100", dateTime: "20230613", issuerCountryCode: "US", description: "LLY(US5324571083) Cash Dividend USD 1.13 per Share (Ordinary Dividend)" },
      { type: "Withholding Tax", symbol: "LLY", assetCategory: "STK", currency: "USD", fxRateToBase: "0.9", amount: "-15", dateTime: "20230613", issuerCountryCode: "US", description: "LLY(US5324571083) Cash Dividend USD 1.13 per Share - US Tax" },
      { type: "Dividends", symbol: "SOLB", assetCategory: "STK", currency: "EUR", fxRateToBase: "1", amount: "40", dateTime: "20230613", issuerCountryCode: "BE" },
      { type: "Withholding Tax", symbol: "SOLB", assetCategory: "STK", currency: "EUR", fxRateToBase: "1", amount: "-12", dateTime: "20230613", issuerCountryCode: "BE", description: "SOLB(BE0003470755) Cash Dividend EUR 4.05 per Share - BE Tax" },
      { type: "Payment In Lieu Of Dividends", symbol: "Vn", assetCategory: "CFD", currency: "USD", fxRateToBase: "0.9", amount: "10", dateTime: "20230613" },
      { type: "871(m) Withholding", symbol: "Vn", assetCategory: "CFD", currency: "USD", fxRateToBase: "0.9", amount: "-3", dateTime: "20230613" },
      { type: "Deposits/Withdrawals", currency: "EUR", fxRateToBase: "1", amount: "1000", dateTime: "20230613" },
    ],
    trades: [
      { levelOfDetail: "EXECUTION", assetCategory: "STK", subCategory: "ETF", currency: "EUR", fxRateToBase: "1", tradeDate: "20230613", fifoPnlRealized: "50", taxes: "-1.2" },
      { levelOfDetail: "EXECUTION", assetCategory: "OPT", currency: "USD", fxRateToBase: "0.9", tradeDate: "20230613", fifoPnlRealized: "-20", taxes: "0" },
      { levelOfDetail: "ORDER", assetCategory: "STK", subCategory: "ETF", currency: "EUR", fxRateToBase: "1", tradeDate: "20230613", fifoPnlRealized: "50", taxes: "-1.2" },
      { levelOfDetail: "EXECUTION", assetCategory: "CASH", currency: "USD", fxRateToBase: "0.9", tradeDate: "20230613", fifoPnlRealized: "2" },
    ],
  }),
  day("2023-07-05", {
    cashTransactions: [
      { type: "Broker Interest Received", currency: "USD", fxRateToBase: "0.9", amount: "20", dateTime: "20230705" },
      { type: "Withholding Tax", currency: "USD", fxRateToBase: "0.9", amount: "-6", dateTime: "20230705" },
      { type: "Broker Interest Paid", currency: "EUR", fxRateToBase: "1", amount: "-4", dateTime: "20230705" },
    ],
  }),
  // A correction in a later statement, dated back to the payment: it counts in that year.
  day("2024-01-03", {
    cashTransactions: [
      { type: "Withholding Tax", symbol: "LLY", assetCategory: "STK", currency: "USD", fxRateToBase: "0.9", amount: "5", dateTime: "20231229", issuerCountryCode: "US", description: "LLY(US5324571083) Cash Dividend - US Tax" },
      { type: "Dividends", symbol: "LLY", assetCategory: "STK", currency: "USD", fxRateToBase: "0.9", amount: "50", dateTime: "20240103;101500", issuerCountryCode: "US" },
    ],
    transactionTaxes: [
      { taxDescription: "Belgian Transaction Tax", currency: "EUR", fxRateToBase: "1", taxAmount: "-3.5", date: "20240103" },
      { taxDescription: "French Daily Trading Tax", currency: "EUR", fxRateToBase: "1", taxAmount: "-1", date: "20240103" },
    ],
  }),
];

describe("yearStatement", () => {
  const y2023 = yearStatement(days, 2023);

  it("covers the year's days", () => {
    expect([y2023.from, y2023.to]).toEqual(["2023-06-13", "2023-07-05"]);
  });

  it("sums gross dividends and payments in lieu in the Base Currency", () => {
    expect(y2023.dividends.gross).toBeCloseTo(130);
    expect(y2023.dividends.paymentsInLieu).toBeCloseTo(9);
  });

  it("splits withholding into Belgian and foreign by the tax's country, including a later correction", () => {
    expect(y2023.dividends.belgianWithholding).toBeCloseTo(-12);
    // US: -15 + 5 (correction) on LLY, -3 on the CFD's 871(m): all × 0.9
    expect(y2023.dividends.foreignWithholding).toBeCloseTo(-11.7);
  });

  it("groups dividends and withholding by country of the payer", () => {
    expect(y2023.dividends.byCountry.map((r) => [r.country, r.dividends, r.paymentsInLieu, r.withholding])).toEqual([
      ["US", 90, 0, expect.closeTo(-11.7)],
      ["BE", 40, 0, -12],
      // A CFD's payment in lieu has no issuer country; its 871(m) withholding is US by definition.
      [null, 0, 9, 0],
    ]);
    expect(y2023.dividends.countryMissing).toBe(true);
  });

  it("keeps withholding on interest apart from dividends", () => {
    expect(y2023.interest).toEqual({ received: 18, paid: -4, withholding: expect.closeTo(-5.4) });
  });

  it("reports realized P&L by Instrument Type from executions only", () => {
    expect(y2023.realized).toMatchObject({ ETF: 50, Stock: 0, Option: -18, CFD: 0, Other: 1.8 });
    expect(y2023.realized.total).toBeCloseTo(33.8);
  });

  it("sums the Trades section's taxes, and has no Transaction Fees breakdown without that section", () => {
    expect(y2023.transactionTaxes).toEqual({ onTrades: -1.2, byDescription: null, tob: null });
  });

  it("reads the Transaction Fees section and picks out the Belgian tax", () => {
    const y2024 = yearStatement(days, 2024);
    expect(y2024.transactionTaxes.byDescription).toEqual([
      { description: "Belgian Transaction Tax", amount: -3.5 },
      { description: "French Daily Trading Tax", amount: -1 },
    ]);
    expect(y2024.transactionTaxes.tob).toBe(-3.5);
    expect(y2024.dividends.gross).toBe(45);
  });

  it("has no missing country when every row has one", () => {
    const s = yearStatement([day("2025-03-03", { cashTransactions: [{ type: "Dividends", symbol: "X", currency: "EUR", amount: "1", dateTime: "20250303", issuerCountryCode: "NL" }] })], 2025);
    expect(s.dividends.byCountry).toEqual([{ country: "NL", dividends: 1, paymentsInLieu: 0, withholding: 0 }]);
    expect(s.dividends.countryMissing).toBe(false);
  });
});

describe("statementYears", () => {
  it("lists the years with days, newest first", () => {
    expect(statementYears(days)).toEqual([2024, 2023]);
  });
});

describe("yearStatementCsv", () => {
  const csv = yearStatementCsv(yearStatement(days, 2023));
  const lines = csv.trimEnd().split("\r\n");

  it("has a header and one line per figure, each with its source", () => {
    expect(lines[0]).toBe("section,item,country,amount_eur,source");
    expect(lines).toContain(
      "Dividends,Belgian withholding tax (roerende voorheffing),BE,-12.00,\"Cash Transactions: types Withholding Tax on an Instrument, country BE\"",
    );
    expect(lines.find((l) => l.startsWith("Interest,Interest received,"))).toMatch(/,18\.00,/);
  });

  it("says it is not tax advice", () => {
    expect(csv).toMatch(/Not tax advice/);
  });

  it("labels realized P&L as information only", () => {
    expect(lines.filter((l) => l.startsWith("Realized P&L (information only)"))).toHaveLength(6);
  });
});
