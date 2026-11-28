import { describe, expect, it } from "vitest";
import { buildAllocation, buildPerformance } from "./analytics";
import type { RawPaAllocation, RawPaPerformance } from "../ibkr/types";

const series = <T,>(extra: T) => ({ id: "U1", baseCurrency: "EUR", start: "20251128", end: "20261128", ...extra });

const performance = (over: Partial<RawPaPerformance> = {}): RawPaPerformance => ({
  pm: "TWR",
  cps: { freq: "D", dates: ["20251128", "20251201", "20261127"], data: [series({ returns: [0.005, -0.002, 0.2306] })] },
  tpps: { freq: "M", dates: ["202511", "202612"], data: [series({ returns: [0.01, -0.0443] })] },
  nav: { freq: "D", dates: ["20251128", "20251201", "20261127"], data: [series({ navs: [398.66, 401.2, 23339.17] })] },
  ...over,
});

describe("buildPerformance", () => {
  it("joins daily account value and cumulative return by date", () => {
    const p = buildPerformance(performance())!;
    expect(p.points).toEqual([
      { date: "2025-11-28", accountValue: 398.66, cumulativeReturn: 0.005 },
      { date: "2025-12-01", accountValue: 401.2, cumulativeReturn: -0.002 },
      { date: "2026-11-27", accountValue: 23339.17, cumulativeReturn: 0.2306 },
    ]);
  });

  it("reports the method, Base Currency and the period's total return", () => {
    const p = buildPerformance(performance())!;
    expect(p.method).toBe("TWR");
    expect(p.baseCurrency).toBe("EUR");
    expect(p.totalReturn).toBe(0.2306);
  });

  it("lists monthly returns", () => {
    expect(buildPerformance(performance())!.monthly).toEqual([
      { month: "2025-11", return: 0.01 },
      { month: "2026-12", return: -0.0443 },
    ]);
  });

  it("returns null when IBKR has no series for the Account", () => {
    const empty = performance({
      cps: { freq: "D", dates: [], data: [] },
      nav: { freq: "D", dates: [], data: [] },
      tpps: { freq: "M", dates: [], data: [] },
    });
    expect(buildPerformance(empty)).toBeNull();
  });

  it("refuses series whose dates and values don't line up", () => {
    const broken = performance();
    broken.nav.data[0].navs.pop();
    expect(() => buildPerformance(broken)).toThrow(/line up/);
  });
});

describe("buildAllocation", () => {
  const raw: RawPaAllocation = {
    allocations: {
      FINANCIAL_INSTRUMENT: { long: { items: [
        { id: "STK", name: "Stocks", weight: 0.255 },
        { id: "ETF", name: "ETFs", weight: 0.511 },
        { id: "CASH", name: "Cash", weight: 0.234 },
      ] } },
      SECTOR: { long: { items: [
        { id: "TE", name: "Technology", weight: 0.213 },
        { id: "XX", name: "Nothing", weight: 0 },
      ] } },
      REGION: { long: { items: [{ id: "EU", name: "Europe", weight: 0.648 }] } },
      COUNTRY: { long: { items: [{ id: "IE", name: "Ireland", weight: 0.511 }] } },
    },
  };

  it("returns the shown dimensions in a fixed order, largest slice first, without empty slices", () => {
    expect(buildAllocation(raw)).toEqual([
      { dimension: "Instrument type", slices: [
        { name: "ETFs", weight: 0.511 },
        { name: "Stocks", weight: 0.255 },
        { name: "Cash", weight: 0.234 },
      ] },
      { dimension: "Sector", slices: [{ name: "Technology", weight: 0.213 }] },
    ]);
  });

  it("leaves out Country and Region, which IBKR reports by fund domicile (Irish-domiciled ETFs read as Ireland/Europe)", () => {
    const dims = buildAllocation(raw).map((d) => d.dimension);
    expect(dims).not.toContain("Country");
    expect(dims).not.toContain("Region");
  });
});
