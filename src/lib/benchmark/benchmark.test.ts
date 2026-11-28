import { describe, expect, it } from "vitest";
import { cumulativeOnDates, historyToCloses } from "./benchmark";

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

describe("historyToCloses", () => {
  it("dates IBKR's daily bars by their UTC day", () => {
    // IBKR stamps European daily bars at 08:00 UTC.
    expect(historyToCloses({ data: [{ t: Date.UTC(2026, 10, 27, 8), c: 127.01 }] })).toEqual([
      { date: "2026-11-27", close: 127.01 },
    ]);
  });

  it("returns nothing for an empty history", () => {
    expect(historyToCloses({})).toEqual([]);
  });
});
