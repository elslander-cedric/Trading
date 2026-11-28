import { describe, expect, it } from "vitest";
import { buildPortfolio, daysToExpiry, parseSnapshotNumber } from "./model";
import type { RawLedger, RawPosition } from "../ibkr/types";

const NOW = new Date("2026-11-28T10:00:00Z");

const stock = (over: Partial<RawPosition> = {}): RawPosition => ({
  conid: 1,
  contractDesc: "ASML",
  assetClass: "STK",
  position: 10,
  currency: "EUR",
  mktPrice: 700,
  mktValue: 7000,
  avgPrice: 600,
  unrealizedPnl: 1000,
  realizedPnl: 0,
  multiplier: 1,
  expiry: null,
  putOrCall: null,
  strike: "0",
  baseMktValue: 7000,
  baseUnrealizedPnl: 1000,
  ...over,
});

const option = (over: Partial<RawPosition> = {}): RawPosition => ({
  conid: 3,
  contractDesc: "AAPL JAN2027 270 C",
  assetClass: "OPT",
  position: -2,
  currency: "USD",
  mktPrice: 5,
  mktValue: -1000,
  avgPrice: 6,
  unrealizedPnl: 200,
  realizedPnl: 0,
  multiplier: 100,
  expiry: "20270108",
  putOrCall: "C",
  strike: 270,
  baseMktValue: -914.48,
  baseUnrealizedPnl: 182.9,
  ...over,
});

const ledger: RawLedger = {
  BASE: { currency: "BASE", cashbalance: 5000, netliquidationvalue: 50000, unrealizedpnl: 4000, exchangerate: 1 },
  EUR: { currency: "EUR", cashbalance: 3000, netliquidationvalue: 30000, unrealizedpnl: 1000, exchangerate: 1 },
  USD: { currency: "USD", cashbalance: 2187.03, netliquidationvalue: 21870, unrealizedpnl: 3000, exchangerate: 0.9144815 },
};

const base = {
  account: { id: "U123", currency: "EUR", type: "INDIVIDUAL" },
  positions: [stock()],
  ledger,
  pnl: { upnl: { "U123.Core": { dpl: 123.45 } } },
  snapshots: [],
  orders: { orders: [] },
  now: NOW,
};

describe("parseSnapshotNumber", () => {
  it("reads plain numbers", () => {
    expect(parseSnapshotNumber("8.973")).toEqual({ value: 8.973, isPriorClose: false });
  });
  it("flags IBKR's C prefix as the prior close", () => {
    expect(parseSnapshotNumber("C111.14")).toEqual({ value: 111.14, isPriorClose: true });
  });
  it("reads percentages as percent numbers", () => {
    expect(parseSnapshotNumber("40.6%")?.value).toBe(40.6);
  });
  it("returns null for missing or unparseable values", () => {
    expect(parseSnapshotNumber(undefined)).toBeNull();
    expect(parseSnapshotNumber("")).toBeNull();
    expect(parseSnapshotNumber("N/A")).toBeNull();
  });
});

describe("daysToExpiry", () => {
  it("counts calendar days until the expiry date", () => {
    expect(daysToExpiry("20261205", NOW)).toBe(7);
  });
  it("is 0 on the expiry day", () => {
    expect(daysToExpiry("20261128", NOW)).toBe(0);
  });
});

describe("buildPortfolio", () => {
  it("takes Account totals from the BASE ledger and Daily P&L from partitioned P&L", () => {
    const p = buildPortfolio(base);
    expect(p.baseCurrency).toBe("EUR");
    expect(p.totals).toEqual({ netLiquidation: 50000, cash: 5000, unrealizedPnl: 4000, dailyPnl: 123.45 });
  });

  it("reports Daily P&L as null when IBKR has not computed it yet", () => {
    expect(buildPortfolio({ ...base, pnl: { upnl: {} } }).totals.dailyPnl).toBeNull();
  });

  it("lists cash per currency with its Base Currency value, excluding the BASE row", () => {
    const { cash } = buildPortfolio(base);
    expect(cash.map((c) => c.currency)).toEqual(["EUR", "USD"]);
    expect(cash[1].baseValue).toBeCloseTo(2000, 0);
  });

  it("drops currencies with no cash", () => {
    const zero = { ...ledger, GBP: { ...ledger.USD, currency: "GBP", cashbalance: 0 } };
    expect(buildPortfolio({ ...base, ledger: zero }).cash.map((c) => c.currency)).not.toContain("GBP");
  });

  it("sorts Positions by Base Currency market value, largest first", () => {
    const positions = [stock({ conid: 1, mktValue: 100 }), stock({ conid: 2, mktValue: 900 })];
    expect(buildPortfolio({ ...base, positions }).positions.map((p) => p.conid)).toEqual([2, 1]);
  });

  it("converts Position values to the Base Currency with the ledger's exchange rate, ignoring the gateway's unconverted base fields", () => {
    // The gateway repeats USD amounts in baseMktValue/baseUnrealizedPnl.
    const usd = stock({ conid: 2, currency: "USD", mktValue: 1000, baseMktValue: 1000, unrealizedPnl: 100, baseUnrealizedPnl: 100 });
    const [p] = buildPortfolio({ ...base, positions: [usd] }).positions;
    expect(p.baseMarketValue).toBeCloseTo(914.48, 2);
    expect(p.baseUnrealizedPnl).toBeCloseTo(91.45, 2);
  });

  it("refuses to guess when a Position's currency has no exchange rate", () => {
    const gbp = stock({ currency: "GBP" });
    expect(() => buildPortfolio({ ...base, positions: [gbp] })).toThrow(/GBP/);
  });

  it("attaches per-position Daily P&L from the snapshot", () => {
    const p = buildPortfolio({ ...base, snapshots: [{ conid: 1, "78": "12.2" }] });
    expect(p.positions[0].dailyPnl).toBe(12.2);
  });

  it("leaves Daily P&L null when the snapshot has no value", () => {
    const p = buildPortfolio(base).positions[0];
    expect(p.dailyPnl).toBeNull();
    expect(p.baseDailyPnl).toBeNull();
  });

  it("converts a Position's Daily P&L to the Base Currency", () => {
    const p = buildPortfolio({ ...base, positions: [option()], snapshots: [{ conid: 3, "78": "100" }] });
    expect(p.positions[0].baseDailyPnl).toBeCloseTo(91.44815);
  });

  it("marks prices that are only the prior close", () => {
    const p = buildPortfolio({ ...base, snapshots: [{ conid: 1, "31": "C701.5" }] });
    expect(p.positions[0].priceIsPriorClose).toBe(true);
  });

  it("describes Options with expiry, strike, right, days to expiry and Greeks", () => {
    const p = buildPortfolio({
      ...base,
      positions: [option()],
      snapshots: [{ conid: 3, "7308": "0.6", "7309": "0.01", "7310": "-0.05", "7311": "0.2", "7633": "40.6%" }],
    });
    const o = p.positions[0];
    expect(o.kind).toBe("option");
    expect(o.option).toEqual({
      underlying: "AAPL",
      right: "call",
      strike: 270,
      expiry: "2027-01-08",
      daysToExpiry: 41,
      multiplier: 100,
      delta: 0.6,
      gamma: 0.01,
      theta: -0.05,
      vega: 0.2,
      impliedVolatility: 40.6,
      // delta × quantity × multiplier: short 2 calls ≈ short 120 shares
      positionDelta: -120,
    });
  });

  it("leaves Greeks null when the snapshot has none", () => {
    const o = buildPortfolio({ ...base, positions: [option()] }).positions[0].option!;
    expect(o.delta).toBeNull();
    expect(o.positionDelta).toBeNull();
  });

  it("maps open orders and skips finished ones", () => {
    const p = buildPortfolio({
      ...base,
      orders: {
        orders: [
          { orderId: 1, ticker: "ASML", secType: "STK", side: "BUY", orderType: "LMT", status: "Submitted", totalSize: 5, filledQuantity: 0, price: "650", timeInForce: "GTC" },
          { orderId: 2, ticker: "ASML", secType: "STK", side: "SELL", orderType: "LMT", status: "Filled", totalSize: 5, filledQuantity: 5 },
          { orderId: 3, ticker: "AAPL", secType: "STK", side: "SELL", orderType: "LMT", status: "Cancelled", totalSize: 1, filledQuantity: 0 },
        ],
      },
    });
    expect(p.openOrders).toEqual([
      { orderId: 1, symbol: "ASML", side: "BUY", type: "LMT", status: "Submitted", quantity: 5, filled: 0, limitPrice: 650, timeInForce: "GTC" },
    ]);
  });
});
