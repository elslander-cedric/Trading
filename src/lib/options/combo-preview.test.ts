import { describe, expect, it } from "vitest";
import { draftCombo, netMid, previewCombo, type AccountCover, type ComboInput, type PricedLeg } from "./combo-preview";

const spy = { conid: 756733, symbol: "SPY", currency: "USD" };
let nextConid = 1;
const leg = (action: "BUY" | "SELL", right: "C" | "P", strike: number, mid: number, ratio = 1, expiry = "2027-01-15"): PricedLeg => ({
  conid: nextConid++,
  action,
  right,
  strike,
  expiry,
  ratio,
  bid: mid - 0.1,
  ask: mid + 0.1,
});
const combo = (legs: PricedLeg[], quantity = 1): ComboInput => ({ underlying: spy, tradingClass: "SPY", multiplier: 100, legs, quantity });
const noCover: AccountCover = { sharesHeld: 0, cash: 0, underlyingPrice: 714 };

describe("previewCombo", () => {
  it("works out a bull call vertical", () => {
    const p = previewCombo(combo([leg("BUY", "C", 700, 21), leg("SELL", "C", 710, 16)]), noCover);
    expect(p.netPrice).toBe(5);
    expect(p.netAmount).toBe(500);
    expect(p.maxLoss).toBe(500);
    expect(p.maxGain).toBe(500);
    expect(p.breakevens).toEqual([705]);
    expect(p.definedRisk).toBe(true);
    expect(p.cover).toEqual({ shares: 0, cash: 0 });
  });

  it("works out an iron condor for a credit", () => {
    const legs = [leg("BUY", "P", 680, 2), leg("SELL", "P", 690, 4), leg("SELL", "C", 730, 4), leg("BUY", "C", 740, 2)];
    const p = previewCombo(combo(legs, 2), noCover);
    expect(p.netPrice).toBe(-4);
    expect(p.netAmount).toBe(-800);
    expect(p.maxGain).toBe(800);
    expect(p.maxLoss).toBe(1200);
    expect(p.breakevens).toEqual([686, 734]);
    expect(p.definedRisk).toBe(true);
  });

  it("works out a call butterfly with a 2× middle Leg", () => {
    const p = previewCombo(combo([leg("BUY", "C", 700, 10), leg("SELL", "C", 710, 5, 2), leg("BUY", "C", 720, 2)]), noCover);
    expect(p.netPrice).toBe(2);
    expect(p.maxLoss).toBe(200);
    expect(p.maxGain).toBe(800);
    expect(p.breakevens).toEqual([702, 718]);
    expect(p.definedRisk).toBe(true);
  });

  it("gives a long call an unlimited gain and the premium as Max Loss", () => {
    const p = previewCombo(combo([leg("BUY", "C", 720, 3)]), noCover);
    expect(p.maxLoss).toBe(300);
    expect(p.maxGain).toBe("unlimited");
    expect(p.breakevens).toEqual([723]);
    expect(p.definedRisk).toBe(true);
  });

  it("refuses a naked short call", () => {
    const p = previewCombo(combo([leg("SELL", "C", 720, 3)]), noCover);
    expect(p.maxLoss).toBe("unlimited");
    expect(p.maxGain).toBe(300);
    expect(p.definedRisk).toBe(false);
    expect(p.problems[0]).toMatch(/Naked short call: covering it needs 100 shares of SPY; the Account holds 0/);
  });

  it("allows a covered call and counts the covering shares in Max Loss", () => {
    const p = previewCombo(combo([leg("SELL", "C", 720, 3)]), { sharesHeld: 150, cash: 0, underlyingPrice: 714 });
    expect(p.definedRisk).toBe(true);
    expect(p.cover).toEqual({ shares: 100, cash: 0 });
    expect(p.maxLoss).toBe(71_100);
    expect(p.maxGain).toBe(900);
    expect(p.breakevens).toEqual([711]);
  });

  it("refuses a 1×2 call ratio spread without shares for the extra short call", () => {
    const p = previewCombo(combo([leg("BUY", "C", 710, 6), leg("SELL", "C", 720, 3, 2)]), noCover);
    expect(p.definedRisk).toBe(false);
    expect(p.cover.shares).toBe(100);
  });

  it("allows a cash-secured put only with the cash at the strike", () => {
    const put = [leg("SELL", "P", 700, 5)];
    const short = previewCombo(combo(put), { sharesHeld: 0, cash: 50_000, underlyingPrice: 714 });
    expect(short.definedRisk).toBe(false);
    expect(short.problems[0]).toMatch(/Naked short put: securing it needs 70000 USD cash/);
    const secured = previewCombo(combo(put), { sharesHeld: 0, cash: 80_000, underlyingPrice: 714 });
    expect(secured.definedRisk).toBe(true);
    expect(secured.cover).toEqual({ shares: 0, cash: 70_000 });
    expect(secured.maxLoss).toBe(69_500);
    expect(secured.maxGain).toBe(500);
    expect(secured.breakevens).toEqual([695]);
  });

  it("can't check cover when the Account can't be read", () => {
    const p = previewCombo(combo([leg("SELL", "P", 700, 5)]), { sharesHeld: null, cash: null, underlyingPrice: null });
    expect(p.definedRisk).toBe(false);
    expect(p.problems[0]).toMatch(/can't be read/);
  });

  it("has no prices when a Leg has no quote", () => {
    const legs = [leg("BUY", "C", 700, 21), { ...leg("SELL", "C", 710, 16), bid: null }];
    const p = previewCombo(combo(legs), noCover);
    expect(p.netPrice).toBeNull();
    expect(p.maxLoss).toBeNull();
    expect(p.breakevens).toEqual([]);
    expect(p.definedRisk).toBe(true);
  });

  it("refuses Legs that can't form one Combo", () => {
    expect(previewCombo(combo([]), noCover).problems).toContain("Add at least one Leg.");
    const twoExpiries = [leg("BUY", "C", 700, 21), leg("SELL", "C", 710, 16, 1, "2027-02-19")];
    expect(previewCombo(combo(twoExpiries), noCover).problems).toContain("All Legs must share one expiry.");
    const a = leg("BUY", "C", 700, 21);
    expect(previewCombo(combo([a, { ...a, action: "SELL" }]), noCover).definedRisk).toBe(false);
    expect(previewCombo(combo([leg("BUY", "C", 700, 21, 0)]), noCover).definedRisk).toBe(false);
    expect(previewCombo(combo([leg("BUY", "C", 700, 21)], 1.5), noCover).definedRisk).toBe(false);
  });
});

describe("netMid", () => {
  it("adds bought Legs and subtracts sold ones at mid, rounded to the cent", () => {
    expect(netMid([leg("BUY", "C", 700, 20.555), leg("SELL", "C", 710, 16)])).toBe(4.56);
  });
});

describe("draftCombo", () => {
  it("hands over Legs, ratio, action and the mid as limit price", () => {
    const input = combo([leg("BUY", "P", 680, 2), leg("SELL", "P", 690, 4)], 3);
    const result = draftCombo(input, previewCombo(input, noCover));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.draft.limitPrice).toBe(-2);
    expect(result.draft.quantity).toBe(3);
    expect(result.draft.legs.map((l) => [l.action, l.right, l.strike, l.ratio])).toEqual([
      ["BUY", "P", 680, 1],
      ["SELL", "P", 690, 1],
    ]);
    expect(result.draft.legs[0]).not.toHaveProperty("bid");
  });

  it("refuses a Combo without Defined Risk", () => {
    const input = combo([leg("SELL", "C", 720, 3)]);
    const result = draftCombo(input, previewCombo(input, noCover));
    expect(result.ok).toBe(false);
  });
});
