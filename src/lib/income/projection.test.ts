import { describe, expect, it } from "vitest";
import type { FlexDay } from "../flex/flex";
import { dividendPayments, inferFrequency, looksStopped, nextPayMonths, perShareOf, projectDividends, type DividendPayment } from "./projection";

const day = (date: string, cashTransactions: Record<string, string>[]): FlexDay => ({
  date,
  changeInNav: undefined,
  priorPeriodPositions: [],
  trades: [],
  cashTransactions,
  conversionRates: {},
});

const payment = (date: string, amount: number, extra: Partial<DividendPayment> = {}): DividendPayment => ({
  key: "1",
  symbol: "IUSA",
  date,
  currency: "USD",
  amount,
  perShare: null,
  fxRateToBase: 0.9,
  ...extra,
});

describe("perShareOf", () => {
  it("reads the rate from IBKR's dividend descriptions", () => {
    expect(perShareOf("IUSA(IE0031442068) CASH DIVIDEND USD 0.2135 PER SHARE")).toEqual({ currency: "USD", amount: 0.2135 });
    expect(perShareOf("AAPL(US0378331005) Cash Dividend USD 0.24 per Share (Ordinary Dividend)")).toEqual({ currency: "USD", amount: 0.24 });
    expect(perShareOf("ICLN(US4642882249) PAYMENT IN LIEU OF DIVIDEND (Ordinary Dividend)")).toBeNull();
    expect(perShareOf(undefined)).toBeNull();
  });
});

describe("dividendPayments", () => {
  it("adds up one day's dividends and payments in lieu, drops reversals and ignores withholding tax", () => {
    const days = [
      day("2026-03-25", [
        { type: "Dividends", conid: "1", symbol: "IUSA", currency: "USD", amount: "20", fxRateToBase: "0.9", dateTime: "20260325;202000", description: "IUSA CASH DIVIDEND USD 0.20 PER SHARE" },
        { type: "Payment In Lieu Of Dividends", conid: "1", symbol: "IUSA", currency: "USD", amount: "2", fxRateToBase: "0.9", dateTime: "20260325" },
        { type: "Withholding Tax", conid: "1", symbol: "IUSA", currency: "USD", amount: "-3", dateTime: "20260325" },
      ]),
      day("2026-04-02", [
        { type: "Dividends", conid: "2", symbol: "X", currency: "EUR", amount: "5", dateTime: "20260402" },
        { type: "Dividends", conid: "2", symbol: "X", currency: "EUR", amount: "-5", dateTime: "20260402" },
      ]),
      day("2026-01-10", [{ type: "Dividends", conid: "1", symbol: "IUSA", currency: "USD", amount: "18", dateTime: "20260110" }]),
    ];
    expect(dividendPayments(days)).toEqual([
      { key: "1", symbol: "IUSA", date: "2026-01-10", currency: "USD", amount: 18, perShare: null, fxRateToBase: 1 },
      { key: "1", symbol: "IUSA", date: "2026-03-25", currency: "USD", amount: 22, perShare: 0.2, fxRateToBase: 0.9 },
    ]);
  });
});

describe("inferFrequency", () => {
  it("takes the median gap between payments", () => {
    expect(inferFrequency(["2025-03-20", "2025-06-19", "2025-09-18", "2025-12-18"]).label).toBe("Quarterly");
    expect(inferFrequency(["2026-01-05", "2026-02-04", "2026-03-05"]).perYear).toBe(12);
    expect(inferFrequency(["2025-06-01", "2025-12-01", "2026-06-01"]).perYear).toBe(2);
    expect(inferFrequency(["2024-05-01", "2025-05-02"])).toEqual({ perYear: 1, label: "Annual", guessed: false });
    // One odd gap (a special dividend) does not change the rhythm.
    expect(inferFrequency(["2025-03-20", "2025-06-19", "2025-06-30", "2025-09-18", "2025-12-18"]).perYear).toBe(4);
  });

  it("guesses annual from a single payment", () => {
    expect(inferFrequency(["2026-05-01"])).toEqual({ perYear: 1, label: "Annual", guessed: true });
  });
});

describe("nextPayMonths", () => {
  const quarterly = inferFrequency(["2026-03-01", "2026-06-01", "2026-09-01"]);

  it("steps from the last pay month through the next 12 months", () => {
    expect(nextPayMonths("2026-09-24", quarterly, "2026-10-05")).toEqual(["2026-12", "2027-03", "2027-06", "2027-09"]);
  });

  it("expects a payment that is due but not yet seen in the current month, and never more than a year's worth", () => {
    expect(nextPayMonths("2026-08-15", quarterly, "2026-12-18")).toEqual(["2026-12", "2027-02", "2027-05", "2027-08"]);
  });

  it("leaves out a payment already received this month", () => {
    const monthly = inferFrequency(["2026-10-03", "2026-11-03", "2026-12-03"]);
    const months = nextPayMonths("2026-12-03", monthly, "2026-12-18");
    expect(months).toHaveLength(11);
    expect(months[0]).toBe("2027-01");
  });
});

describe("looksStopped", () => {
  it("allows half an interval plus a month of delay", () => {
    const quarterly = inferFrequency(["2026-03-01", "2026-06-01"]);
    expect(looksStopped("2026-08-15", quarterly, "2026-12-18")).toBe(false);
    expect(looksStopped("2026-06-01", quarterly, "2026-12-18")).toBe(true);
  });
});

describe("projectDividends", () => {
  const payments = [
    payment("2026-03-25", 20, { perShare: 0.2 }),
    payment("2026-06-25", 20, { perShare: 0.2 }),
    payment("2026-09-24", 21, { perShare: 0.21 }),
    payment("2026-05-10", 30, { key: "9", symbol: "ABC", currency: "EUR", fxRateToBase: 1 }),
    payment("2023-06-13", 4, { key: "7", symbol: "OLD", currency: "USD" }),
  ];
  const base = { payments, fxToBase: { USD: 0.8 }, baseCurrency: "EUR", today: "2026-12-18" };

  it("multiplies the last per-share amount by today's quantity", () => {
    const p = projectDividends({ ...base, holdings: [{ conid: "1", symbol: "IUSA", currency: "EUR", quantity: 200, value: 10_000 }] });
    expect(p.window).toEqual({ from: "2026-12", to: "2027-11" });
    const [iusa] = p.instruments;
    expect(iusa).toMatchObject({ basis: "per-share", perPayment: 42, months: ["2026-12", "2027-03", "2027-06", "2027-09"], income: 168, paymentsSeen: 3 });
    expect(iusa.frequency.label).toBe("Quarterly");
    expect(iusa.incomeBase).toBeCloseTo(134.4);
    expect(iusa.yield).toBeCloseTo(0.01344);
    expect(p.months[0]).toEqual({ month: "2026-12", totalBase: expect.closeTo(33.6), items: [{ symbol: "IUSA", base: expect.closeTo(33.6) }] });
    expect(p.months[1].totalBase).toBe(0);
    expect(p.totalBase).toBeCloseTo(134.4);
  });

  it("repeats the last payment when the quantity or the per-share amount is unknown, and has no yield without a value", () => {
    const p = projectDividends({
      ...base,
      holdings: [
        { conid: "1", symbol: "IUSA", currency: "EUR", quantity: null, value: null },
        { conid: "9", symbol: "ABC", currency: "EUR", quantity: 10, value: 500 },
      ],
    });
    const bySymbol = Object.fromEntries(p.instruments.map((i) => [i.symbol, i]));
    expect(bySymbol.IUSA).toMatchObject({ basis: "last-payment", perPayment: 21, income: 84, yield: null });
    // One payment seen: guessed annual, next in May.
    expect(bySymbol.ABC).toMatchObject({ basis: "last-payment", months: ["2027-05"], income: 30, incomeBase: 30, yield: 0.06 });
    expect(bySymbol.ABC.frequency.guessed).toBe(true);
  });

  it("lists held non-payers and instruments that stopped paying, and ignores payments of instruments no longer held", () => {
    const p = projectDividends({
      ...base,
      holdings: [
        { conid: "7", symbol: "OLD", currency: "USD", quantity: 5, value: 100 },
        { conid: "3", symbol: "IWDA", currency: "EUR", quantity: 5, value: 500 },
      ],
    });
    expect(p.instruments).toEqual([]);
    expect(p.stopped).toEqual([{ key: "7", symbol: "OLD", lastDate: "2023-06-13", frequency: expect.objectContaining({ perYear: 1 }) }]);
    expect(p.nonPayers).toEqual(["IWDA"]);
    expect(p.totalBase).toBe(0);
  });

  it("matches by symbol when the conids differ, and falls back to the payment day's rate", () => {
    const p = projectDividends({ ...base, fxToBase: {}, holdings: [{ conid: "other", symbol: "IUSA", currency: "USD", quantity: 100, value: 1000 }] });
    expect(p.instruments[0].incomeBase).toBeCloseTo(84 * 0.9);
    expect(p.instruments[0].yield).toBeNull(); // no rate for the USD value
    expect(p.missingRates).toEqual([]);
  });
});
