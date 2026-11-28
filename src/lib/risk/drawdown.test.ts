import { describe, expect, it } from "vitest";
import { deepestFall, drawdowns } from "./drawdown";

// Cumulative returns: up to +10%, down to -1% (a 10% fall from the high), back to +12%.
const series = [
  { date: "2026-01-01", value: 0 },
  { date: "2026-01-02", value: 0.1 },
  { date: "2026-01-03", value: 0.045 },
  { date: "2026-01-04", value: -0.01 },
  { date: "2026-01-05", value: 0.1 },
  { date: "2026-01-06", value: 0.12 },
];

describe("drawdowns", () => {
  it("measures each day against the highest value so far", () => {
    const dd = drawdowns(series).map((p) => p.value);
    expect(dd[0]).toBe(0);
    expect(dd[1]).toBe(0);
    expect(dd[2]).toBeCloseTo(1.045 / 1.1 - 1, 10); // -5%
    expect(dd[3]).toBeCloseTo(0.99 / 1.1 - 1, 10); // -10%
    expect(dd[4]).toBeCloseTo(0, 10);
    expect(dd[5]).toBe(0);
  });

  it("is never positive", () => {
    expect(drawdowns(series).every((p) => p.value <= 0)).toBe(true);
  });

  it("starts at the first value even when the series starts below zero", () => {
    expect(drawdowns([{ date: "a", value: -0.2 }, { date: "b", value: -0.3 }])[1].value).toBeCloseTo(0.7 / 0.8 - 1, 10);
  });
});

describe("deepestFall", () => {
  it("finds the depth, the high before it, the low, and when the high was regained", () => {
    expect(deepestFall(series)).toEqual({
      depth: expect.closeTo(-0.1, 10),
      peakDate: "2026-01-02",
      troughDate: "2026-01-04",
      recoveredDate: "2026-01-05",
    });
  });

  it("reports no recovery while still below the previous high", () => {
    expect(deepestFall(series.slice(0, 4))?.recoveredDate).toBeNull();
  });

  it("returns null when the Account never fell", () => {
    expect(deepestFall([{ date: "a", value: 0 }, { date: "b", value: 0.05 }])).toBeNull();
  });
});
