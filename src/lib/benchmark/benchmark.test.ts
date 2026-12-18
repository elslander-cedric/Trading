import { describe, expect, it } from "vitest";
import { barsToCloses, cumulativeOnDates, oneYearBefore } from "./benchmark";

describe("cumulativeOnDates", () => {
  const closes = [
    { date: "2026-01-02", close: 100 },
    { date: "2026-01-05", close: 110 },
    { date: "2026-01-06", close: 99 },
  ];

  it("starts at 0 on the first date and follows the close from there", () => {
    expect(cumulativeOnDates(closes, ["2026-01-02", "2026-01-05", "2026-01-06"])).toEqual([
      { date: "2026-01-02", value: 0 },
      { date: "2026-01-05", value: expect.closeTo(0.1, 10) },
      { date: "2026-01-06", value: expect.closeTo(-0.01, 10) },
    ]);
  });

  it("carries the last close forward over days the index didn't trade", () => {
    const out = cumulativeOnDates(closes, ["2026-01-02", "2026-01-03", "2026-01-05"]);
    expect(out[1]).toEqual({ date: "2026-01-03", value: 0 });
  });

  it("skips Account dates before the index history begins, then starts at 0", () => {
    const out = cumulativeOnDates(closes, ["2025-12-31", "2026-01-05", "2026-01-06"]);
    expect(out.map((p) => p.date)).toEqual(["2026-01-05", "2026-01-06"]);
    expect(out[0].value).toBe(0);
  });

  it("does not depend on the order closes arrive in", () => {
    const shuffled = [closes[2], closes[0], closes[1]];
    expect(cumulativeOnDates(shuffled, ["2026-01-02", "2026-01-06"])[1].value).toBeCloseTo(-0.01, 10);
  });
});

describe("barsToCloses", () => {
  const bars = [
    { date: "2025-12-17", open: 1, high: 1, low: 1, close: 100, volume: 0 },
    { date: "2025-12-18", open: 1, high: 1, low: 1, close: 101, volume: 0 },
    { date: "2026-12-18", open: 1, high: 1, low: 1, close: 127.01, volume: 0 },
  ];

  it("keeps the closes from the given date on", () => {
    expect(barsToCloses(bars, "2025-12-18")).toEqual([
      { date: "2025-12-18", close: 101 },
      { date: "2026-12-18", close: 127.01 },
    ]);
  });

  it("returns nothing for an empty history", () => {
    expect(barsToCloses([], "2025-12-18")).toEqual([]);
  });
});

describe("oneYearBefore", () => {
  it("is the same calendar day a year earlier", () => {
    expect(oneYearBefore(new Date("2026-12-18T10:00:00Z"))).toBe("2025-12-18");
  });
});
