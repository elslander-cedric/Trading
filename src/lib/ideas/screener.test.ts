import { describe, expect, it } from "vitest";
import { SCAN_MARKETS } from "./checklist";
import { scanConids, scanRequest } from "./screener";

describe("scanRequest", () => {
  it("asks the backend for one market and scan, with only the filters that are set", () => {
    expect(scanRequest("TOP_PERC_GAIN", SCAN_MARKETS.AEB, { minPrice: 5, minAvgVolume: 0 })).toEqual({
      instrument: "STOCK.EU",
      location: "STK.EU.AEB",
      scanCode: "TOP_PERC_GAIN",
      priceAbove: 5,
      avgVolumeAbove: null,
      rows: 50,
    });
    expect(scanRequest("MOST_ACTIVE", SCAN_MARKETS.US)).toMatchObject({ priceAbove: null, avgVolumeAbove: null });
  });
});

describe("scanConids", () => {
  it("keeps share listings in the scanner's order, once each", () => {
    const row = (conId: number, secType = "STK") => ({ rank: 0, conId, symbol: "X", secType, exchange: "NASDAQ", currency: "USD" });
    expect(scanConids({ rows: [row(3), row(1), row(3), row(2, "WAR")], precise: false })).toEqual([3, 1]);
  });
});
