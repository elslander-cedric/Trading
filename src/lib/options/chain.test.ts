import { describe, expect, it } from "vitest";
import type { BackendOptionContract, BackendOptionQuote } from "../backend/market";
import { chainDataType, chainRows, dataTypeLabel, daysToExpiry, mid, strikesAround } from "./chain";

const contract = (conId: number, strike: number, right: "C" | "P"): BackendOptionContract => ({
  conId,
  symbol: "SPY",
  tradingClass: "SPY",
  expiry: "2027-01-15",
  strike,
  right,
  multiplier: 100,
  exchange: "SMART",
  currency: "USD",
});
const quote = (conId: number, dataType: BackendOptionQuote["dataType"]): BackendOptionQuote => ({
  conId,
  bid: 1,
  ask: 1.2,
  last: null,
  close: null,
  impliedVol: 0.2,
  delta: 0.5,
  gamma: null,
  vega: null,
  theta: null,
  underlyingPrice: 714,
  dataType,
});

describe("strikesAround", () => {
  const strikes = [690, 695, 700, 705, 710, 715, 720, 725, 730];
  it("takes half below and half above the price", () => {
    expect(strikesAround(strikes, 712, 4)).toEqual([705, 710, 715, 720]);
  });
  it("shifts the window at the ends of the list", () => {
    expect(strikesAround(strikes, 600, 3)).toEqual([690, 695, 700]);
    expect(strikesAround(strikes, 900, 3)).toEqual([720, 725, 730]);
    expect(strikesAround(strikes, 712, 20)).toEqual(strikes);
  });
  it("keeps only multiples of the step", () => {
    expect(strikesAround([...strikes, 711, 712.5], 712, 4, 10)).toEqual([700, 710, 720, 730]);
    expect(strikesAround([282.5, 285, 287.5, 290], 286, 2, 2.5)).toEqual([285, 287.5]);
  });
});

describe("chainRows", () => {
  it("puts calls and puts side by side by strike", () => {
    const rows = chainRows([contract(3, 710, "P"), contract(1, 705, "C"), contract(2, 710, "C")], [quote(2, "delayed")]);
    expect(rows.map((r) => r.strike)).toEqual([705, 710]);
    expect(rows[0].put).toBeNull();
    expect(rows[1].call?.quote?.conId).toBe(2);
    expect(rows[1].put?.quote).toBeNull();
  });
});

describe("helpers", () => {
  it("takes the mid only of an uncrossed quote", () => {
    expect(mid(1, 1.2)).toBe(1.1);
    expect(mid(null, 1.2)).toBeNull();
    expect(mid(1.3, 1.2)).toBeNull();
  });
  it("labels the chain by its most common data type", () => {
    expect(chainDataType([quote(1, "delayed"), quote(2, "delayed"), quote(3, "frozen"), null])).toBe("delayed");
    expect(chainDataType([null])).toBeNull();
    expect(dataTypeLabel("delayed-frozen")).toMatch(/Delayed and frozen/);
  });
  it("counts days to expiry", () => {
    expect(daysToExpiry("2027-01-15", "2026-12-18")).toBe(28);
  });
});
