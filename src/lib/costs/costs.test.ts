import { describe, expect, it } from "vitest";
import { dayCosts, summarizeCosts } from "./costs";
import type { FlexDay } from "../flex/flex";
import { trimDay } from "../history/trim";

const day = (over: Partial<FlexDay>): FlexDay => ({
  date: "2026-03-02",
  changeInNav: { currency: "EUR", startingValue: "10000", endingValue: "10000" },
  priorPeriodPositions: [],
  trades: [],
  cashTransactions: [],
  conversionRates: { USD: 0.9 },
  ...over,
});

const usStock = {
  tradeID: "1",
  assetCategory: "STK",
  subCategory: "COMMON",
  currency: "USD",
  quantity: "10",
  tradePrice: "100",
  multiplier: "1",
  ibCommission: "-2",
  ibCommissionCurrency: "USD",
  levelOfDetail: "EXECUTION",
};

describe("dayCosts", () => {
  it("counts a trade's commission and value in the Base Currency", () => {
    const d = dayCosts(day({ trades: [usStock] }));
    expect(d.tradedValue).toBeCloseTo(900); // 10 × 100 USD at 0.9
    expect(d.items).toEqual([{ kind: "commissions", group: "Stock", currency: "USD", amount: expect.closeTo(1.8) }]);
    expect(d.feesUnbundled).toBe(false);
    expect(d.taxesReported).toBe(false);
  });

  it("uses the multiplier for Options, and the full exposure for CFDs", () => {
    const d = dayCosts(
      day({
        trades: [
          { ...usStock, assetCategory: "OPT", quantity: "-1", tradePrice: "2.5", multiplier: "100" },
          { ...usStock, assetCategory: "CFD", currency: "EUR", ibCommissionCurrency: "EUR", quantity: "-50", tradePrice: "20" },
        ],
      }),
    );
    expect(d.tradedValue).toBeCloseTo(250 * 0.9 + 1000);
    expect(d.items.map((i) => i.group)).toEqual(["Option", "CFD"]);
  });

  it("counts currency conversions as conversion costs, not as traded value", () => {
    const fx = { assetCategory: "CASH", symbol: "EUR.USD", currency: "USD", quantity: "1000", tradePrice: "1.1", ibCommission: "-1.7", ibCommissionCurrency: "EUR" };
    const d = dayCosts(day({ trades: [fx] }));
    expect(d.tradedValue).toBe(0);
    expect(d.items).toEqual([{ kind: "fxConversion", group: null, currency: "EUR", amount: 1.7 }]);
  });

  it("splits exchange and regulatory fees out of the commission when Commission Details are there", () => {
    const detail = { tradeID: "1", brokerExecutionCharge: "1.5", thirdPartyExecutionCharge: "0.3", regSection31TransactionFee: "0.2", totalCommission: "2" };
    const d = dayCosts(day({ trades: [usStock], commissionDetails: [detail] }));
    const byKind = Object.fromEntries(d.items.map((i) => [i.kind, i.amount]));
    expect(byKind.commissions).toBeCloseTo(1.5 * 0.9);
    expect(byKind.exchangeFees).toBeCloseTo(0.5 * 0.9);
    expect(d.feesUnbundled).toBe(true);
  });

  it("counts the trade's taxes, such as the TOB, in the trade's currency", () => {
    const d = dayCosts(day({ trades: [{ ...usStock, currency: "EUR", ibCommissionCurrency: "EUR", taxes: "-3.5" }] }));
    expect(d.items).toContainEqual({ kind: "transactionTaxes", group: "Stock", currency: "EUR", amount: 3.5 });
    expect(d.taxesReported).toBe(true);
  });

  it("reads interest paid, fees and commission adjustments from Cash Transactions, refunds lowering them", () => {
    const d = dayCosts(
      day({
        cashTransactions: [
          { type: "Broker Interest Paid", currency: "USD", amount: "-10" },
          { type: "Other Fees", currency: "EUR", amount: "-4.5" },
          { type: "Other Fees", currency: "EUR", amount: "1.5" },
          { type: "Commission Adjustments", currency: "EUR", amount: "0.5" },
          { type: "Broker Interest Received", currency: "EUR", amount: "8" },
          { type: "Dividends", currency: "EUR", amount: "3" },
        ],
      }),
    );
    expect(d.items).toEqual([
      { kind: "interestPaid", group: null, currency: "USD", amount: 9 },
      { kind: "otherFees", group: null, currency: "EUR", amount: 4.5 },
      { kind: "otherFees", group: null, currency: "EUR", amount: -1.5 },
      { kind: "commissions", group: "Other", currency: "EUR", amount: -0.5 },
    ]);
  });

  it("skips Order and Closed Lot rows, which repeat the execution", () => {
    expect(dayCosts(day({ trades: [usStock, { ...usStock, levelOfDetail: "ORDER" }] })).items).toHaveLength(1);
  });

  it("gives the same costs after the day is trimmed for the cache", () => {
    const detail = { tradeID: "1", brokerExecutionCharge: "1.5", thirdPartyRegulatoryCharge: "0.5", accountId: "U1" };
    const full = day({ trades: [{ ...usStock, taxes: "0", accountId: "U1" }], commissionDetails: [detail] });
    expect(dayCosts(trimDay(full))).toEqual(dayCosts(full));
  });
});

describe("summarizeCosts", () => {
  const days = [
    dayCosts(day({ date: "2025-12-30", changeInNav: { currency: "EUR", endingValue: "8000" }, trades: [usStock] })),
    dayCosts(day({ date: "2026-01-05", changeInNav: { currency: "EUR", endingValue: "10000" }, trades: [usStock] })),
    dayCosts(
      day({
        date: "2026-02-03",
        changeInNav: { currency: "EUR", endingValue: "12000" },
        trades: [{ ...usStock, subCategory: "ETF", currency: "EUR", ibCommission: "-3", ibCommissionCurrency: "EUR" }],
        cashTransactions: [{ type: "Broker Interest Paid", currency: "EUR", amount: "-6" }],
      }),
    ),
  ];

  it("totals a period per kind, as a share of traded value and of the average Net Liquidation Value", () => {
    const s = summarizeCosts(days, "2026-01-01", "2026-12-31");
    expect(s.byKind.commissions).toBeCloseTo(1.8 + 3);
    expect(s.byKind.interestPaid).toBe(6);
    expect(s.total).toBeCloseTo(10.8);
    expect(s.tradedValue).toBeCloseTo(900 + 1000);
    expect(s.ofTradedValue).toBeCloseTo(10.8 / 1900);
    expect(s.averageNav).toBe(11000);
    expect(s.ofAverageNav).toBeCloseTo(10.8 / 11000);
  });

  it("splits commissions per Instrument Type and per currency", () => {
    const s = summarizeCosts(days, "2026-01-01", "2026-12-31");
    expect(s.commissionsByGroup).toEqual([
      { name: "ETF", amount: 3 },
      { name: "Stock", amount: expect.closeTo(1.8) },
    ]);
    expect(s.commissionsByCurrency).toEqual([
      { name: "EUR", amount: 3 },
      { name: "USD", amount: expect.closeTo(1.8) },
    ]);
  });

  it("shows months within one year, and years over several", () => {
    expect(summarizeCosts(days, "2026-01-01", "2026-12-31").buckets.map((b) => b.label)).toEqual(["2026-01", "2026-02"]);
    const all = summarizeCosts(days, "2025-01-01", "2026-12-31");
    expect(all.bucketUnit).toBe("year");
    expect(all.buckets.map((b) => [b.label, b.total])).toEqual([
      ["2025", expect.closeTo(1.8)],
      ["2026", expect.closeTo(10.8)],
    ]);
  });

  it("draws all costs plus each group paid, cumulatively", () => {
    const s = summarizeCosts(days, "2026-01-01", "2026-12-31");
    expect(s.lines.map((l) => l.name)).toEqual(["All costs", "Trading costs", "Interest paid"]);
    expect(s.lines[0].points.map((p) => p.value)).toEqual([expect.closeTo(1.8), expect.closeTo(10.8)]);
    expect(summarizeCosts(days, "2025-01-01", "2025-12-31").lines.map((l) => l.name)).toEqual(["All costs"]);
  });

  it("has no percentages when nothing was traded or no value is known", () => {
    const s = summarizeCosts([dayCosts(day({ changeInNav: undefined }))], "2026-01-01", "2026-12-31");
    expect(s.ofTradedValue).toBeNull();
    expect(s.ofAverageNav).toBeNull();
    expect(s.lines).toEqual([]);
  });
});
