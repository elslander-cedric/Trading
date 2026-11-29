import { describe, expect, it } from "vitest";
import { atr, ema, last, range, rsi, toBars, volumeRatio, type Bar } from "./indicators";

const bar = (close: number, i: number, over: Partial<Bar> = {}): Bar => ({
  date: `2026-01-${String(i + 1).padStart(2, "0")}`,
  open: close,
  high: close + 1,
  low: close - 1,
  close,
  volume: 100,
  ...over,
});

describe("ema", () => {
  it("starts with the simple average, then weights new values by 2 / (period + 1)", () => {
    const out = ema([1, 2, 3, 4, 5], 3);
    expect(out.slice(0, 2)).toEqual([null, null]);
    expect(out[2]).toBe(2);
    expect(out[3]).toBe(3); // 4 × 0.5 + 2 × 0.5
    expect(out[4]).toBe(4);
  });

  it("is all null without enough values", () => {
    expect(ema([1, 2], 3)).toEqual([null, null]);
  });
});

describe("rsi", () => {
  it("is 100 when prices only rise, 0 when they only fall and 50 when flat", () => {
    const up = Array.from({ length: 20 }, (_, i) => 100 + i);
    expect(last(rsi(up))).toBe(100);
    expect(last(rsi([...up].reverse()))).toBe(0);
    expect(last(rsi(Array(20).fill(100)))).toBe(50);
  });

  it("needs period + 1 closes", () => {
    expect(last(rsi(Array.from({ length: 14 }, (_, i) => i)))).toBeNull();
    expect(last(rsi(Array.from({ length: 15 }, (_, i) => i)))).toBe(100);
  });

  it("matches a hand-computed value", () => {
    // Gains 1, 1 and loss 1 over period 3: avg gain 2/3, avg loss 1/3, RS 2 → 66.67
    expect(last(rsi([10, 11, 12, 11], 3))).toBeCloseTo(66.667, 2);
  });
});

describe("atr", () => {
  it("uses the true range, including gaps from the previous close", () => {
    const bars = [bar(100, 0), bar(100, 1), bar(110, 2, { high: 111, low: 109 })];
    // True ranges: 2, 2, max(2, 11, 9) = 11 → Wilder(2) from index 1: (2 + 11) / 2
    expect(atr(bars, 2)).toEqual([null, null, 6.5]);
  });
});

describe("volumeRatio and range", () => {
  it("compares the latest volume with the prior average", () => {
    const bars = [...Array.from({ length: 20 }, (_, i) => bar(100, i)), bar(100, 20, { volume: 250 })];
    expect(volumeRatio(bars)).toBe(2.5);
    expect(volumeRatio(bars.slice(0, 5))).toBeNull();
  });

  it("finds the high, the low and where the close sits", () => {
    const bars = [bar(100, 0), bar(120, 1), bar(110, 2)];
    expect(range(bars)).toEqual({ low: 99, high: 121, position: 0.5 });
  });
});

describe("toBars", () => {
  it("turns gateway bars into dated bars and drops empty ones", () => {
    expect(toBars([{ t: Date.UTC(2026, 0, 2, 14, 30), o: 1, h: 2, l: 0.5, c: 1.5, v: 10 }, { t: 0, o: 0, h: 0, l: 0, c: 0, v: 0 }])).toEqual([
      { date: "2026-01-02", open: 1, high: 2, low: 0.5, close: 1.5, volume: 10 },
    ]);
  });
});
