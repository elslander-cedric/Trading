import { describe, expect, it } from "vitest";
import type { TradingModeInfo } from "../backend/orders";
import type { ComboDraft } from "./combo";
import {
  applyOrderEvent,
  comboLabel,
  comboTicketProblems,
  defaultNetPrice,
  driftedFromEntry,
  entryDrift,
  comboMarketableWarning,
  limitFor,
  marketableWarning,
  liveOrderWorking,
  newLiveOrder,
  orderFigures,
  parseNumber,
  signedNetPrice,
  stockTicketProblems,
  tradingModeBlockers,
} from "./ticket";

describe("parseNumber", () => {
  it("reads a decimal comma or point, and nothing else", () => {
    expect(parseNumber("12,5")).toBe(12.5);
    expect(parseNumber(" 3.25 ")).toBe(3.25);
    expect(parseNumber("")).toBeNull();
    expect(parseNumber("abc")).toBeNull();
  });
});

describe("stockTicketProblems", () => {
  it("passes a buy with a whole quantity and a price", () => {
    expect(stockTicketProblems({ action: "BUY", quantity: 10, limitPrice: 200, held: 0 }, "AAPL")).toEqual([]);
  });

  it("asks for a whole quantity and a price above 0", () => {
    expect(stockTicketProblems({ action: "BUY", quantity: 1.5, limitPrice: 0, held: 0 }, "AAPL")).toHaveLength(2);
  });

  it("lets a sell only reduce a Position", () => {
    expect(stockTicketProblems({ action: "SELL", quantity: 5, limitPrice: 200, held: 10 }, "AAPL")).toEqual([]);
    expect(stockTicketProblems({ action: "SELL", quantity: 11, limitPrice: 200, held: 10 }, "AAPL")[0]).toMatch(/only reduce/);
    expect(stockTicketProblems({ action: "SELL", quantity: 1, limitPrice: 200, held: 0 }, "AAPL")[0]).toMatch(/no Position in AAPL/);
    expect(stockTicketProblems({ action: "SELL", quantity: 1, limitPrice: 200, held: null }, "AAPL")[0]).toMatch(/can't be read/);
  });
});

describe("orderFigures", () => {
  it("gives the value in its currency, the Base Currency and as a share of NLV", () => {
    expect(orderFigures(10, 200, 0.9, 100_000)).toEqual({ value: 2000, baseValue: 1800, ofNlv: 0.018 });
  });

  it("uses the multiplier and the size of a credit", () => {
    expect(orderFigures(2, -1.5, 1, 10_000, 100).value).toBe(300);
  });

  it("leaves out what needs a rate", () => {
    expect(orderFigures(10, 200, null, 100_000)).toEqual({ value: 2000, baseValue: null, ofNlv: null });
  });
});

const info: TradingModeInfo = {
  mode: "read-only",
  since: "2026-12-18T10:00:00Z",
  reason: "The backend started.",
  account: "DUR401751",
  paperAccount: true,
  liveAccountAllowed: false,
  accountLocked: null,
  orderValueLimit: 5000,
  limitCurrency: "EUR",
  currencyLimits: { EUR: 5000, USD: 5500 },
  settingsProblem: null,
  reviewValidSeconds: 60,
};

describe("limitFor", () => {
  it("takes a currency's own limit, else the main one", () => {
    expect(limitFor(info, "USD")).toEqual({ amount: 5500, currency: "USD" });
    expect(limitFor(info, "GBP")).toEqual({ amount: 5000, currency: "EUR" });
    expect(limitFor({ ...info, orderValueLimit: null, limitCurrency: null }, "USD")).toBeNull();
  });
});

describe("tradingModeBlockers", () => {
  it("is empty when the engine would allow Trading Mode", () => {
    expect(tradingModeBlockers(info)).toEqual([]);
  });

  it("says why it would refuse", () => {
    expect(tradingModeBlockers({ ...info, account: null })).toEqual(["IB Gateway is not connected."]);
    expect(tradingModeBlockers({ ...info, accountLocked: "U123 is a live account." })).toEqual(["U123 is a live account."]);
    expect(tradingModeBlockers({ ...info, settingsProblem: "No Order Value Limit." })).toEqual(["No Order Value Limit."]);
  });
});

describe("entry drift", () => {
  it("measures the live price against the entry", () => {
    expect(entryDrift(102, 100)).toBeCloseTo(0.02);
  });

  it("flags only more than the threshold, either way", () => {
    expect(driftedFromEntry(102, 100, 2)).toBe(false);
    expect(driftedFromEntry(102.01, 100, 2)).toBe(true);
    expect(driftedFromEntry(97.9, 100, 2)).toBe(true);
    expect(driftedFromEntry(null, 100, 2)).toBe(false);
  });
});

const draft: ComboDraft = {
  underlying: { conid: 265598, symbol: "AAPL", currency: "USD" },
  tradingClass: "AAPL",
  multiplier: 100,
  legs: [
    { conid: 2, action: "SELL", right: "C", strike: 340, expiry: "2027-01-08", ratio: 1 },
    { conid: 1, action: "BUY", right: "C", strike: 330, expiry: "2027-01-08", ratio: 1 },
  ],
  quantity: 1,
  limitPrice: 4.1,
  cover: { shares: 0, cash: 0 },
};

describe("Combo prices", () => {
  it("defaults to the draft's mid, as a debit or a credit", () => {
    expect(defaultNetPrice(draft)).toEqual({ amount: 4.1, debit: true });
    expect(defaultNetPrice({ limitPrice: -1.2 })).toEqual({ amount: 1.2, debit: false });
    expect(defaultNetPrice({ limitPrice: null })).toBeNull();
  });

  it("signs the limit the IBKR way: a credit is negative", () => {
    expect(signedNetPrice({ amount: 1.2, debit: false })).toBe(-1.2);
    expect(signedNetPrice({ amount: 4, debit: true })).toBe(4);
  });

  it("asks for a quantity and a price", () => {
    expect(comboTicketProblems(1, 4)).toEqual([]);
    expect(comboTicketProblems(0, null)).toHaveLength(2);
  });

  it("labels a Combo by its strikes, a single Option by its side", () => {
    expect(comboLabel(draft)).toBe("AAPL 2027-01-08 330/340 C");
    expect(comboLabel({ ...draft, legs: [draft.legs[1]] })).toBe("Buy AAPL 2027-01-08 330 C");
  });
});

describe("live order status", () => {
  const start = newLiveOrder("j1", 8);

  it("follows the order's status and IBKR's notices", () => {
    let o = applyOrderEvent(start, { name: "orderStatus", data: { journalId: "j1", orderId: 8, permId: 1, status: "PreSubmitted", filled: 0, remaining: 1, avgFillPrice: null } });
    expect(o).toMatchObject({ status: "PreSubmitted", remaining: 1 });
    expect(liveOrderWorking(o)).toBe(true);
    o = applyOrderEvent(o, { name: "orderError", data: { journalId: "j1", orderId: 8, code: 202, message: "Order Canceled - reason:" } });
    o = applyOrderEvent(o, { name: "orderStatus", data: { journalId: "j1", orderId: 8, permId: 1, status: "Cancelled", filled: 0, remaining: 1, avgFillPrice: null } });
    expect(o.messages).toEqual([{ code: 202, message: "Order Canceled - reason:" }]);
    expect(liveOrderWorking(o)).toBe(false);
  });

  it("ignores other orders' events", () => {
    const other = applyOrderEvent(start, { name: "orderStatus", data: { journalId: "j2", orderId: 9, permId: 2, status: "Filled", filled: 1, remaining: 0, avgFillPrice: 1 } });
    expect(other).toBe(start);
  });
});

describe("marketable warnings", () => {
  it("warns of a buy at or above the ask and a sell at or below the bid", () => {
    expect(marketableWarning("BUY", 338.2, 338.09, 338.14)).toMatch(/may fill at once/);
    expect(marketableWarning("BUY", 200, 338.09, 338.14)).toBeNull();
    expect(marketableWarning("SELL", 338, 338.09, 338.14)).toMatch(/may fill at once/);
    expect(marketableWarning("SELL", 400, 338.09, 338.14)).toBeNull();
    expect(marketableWarning("BUY", 400, null, null)).toBeNull();
  });

  it("warns of a Combo debit above the mid, a credit below it, or the other side", () => {
    // The paper test that filled: a 0.50 debit on a spread whose mid was 0.39.
    expect(comboMarketableWarning({ amount: 0.5, debit: true }, 0.39)).toMatch(/above the mid/);
    expect(comboMarketableWarning({ amount: 0.05, debit: true }, 0.39)).toBeNull();
    expect(comboMarketableWarning({ amount: 0.2, debit: false }, -0.39)).toMatch(/below the mid/);
    expect(comboMarketableWarning({ amount: 0.6, debit: false }, -0.39)).toBeNull();
    expect(comboMarketableWarning({ amount: 0.39, debit: false }, 0.39)).toMatch(/check the side/);
  });
});
