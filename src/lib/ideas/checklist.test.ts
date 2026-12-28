import { describe, expect, it } from "vitest";
import { availabilityLabel, buildEvidence, chartSeries, earningsWarning, scanMarketFor, toQuote, type ChecklistInput } from "./checklist";
import type { Bar } from "./indicators";

const bars: Bar[] = Array.from({ length: 300 }, (_, i) => {
  const close = 100 + i * 0.5;
  const d = new Date(Date.UTC(2025, 0, 1) + i * 86_400_000).toISOString().slice(0, 10);
  return { date: d, open: close, high: close + 1, low: close - 1, close, volume: 1000 };
});

const input: ChecklistInput = {
  instrument: { conid: 265598, symbol: "AAPL", name: "APPLE INC", exchange: "NASDAQ", currency: "USD", type: "Stock" },
  now: new Date("2026-11-29T12:00:00Z"),
  quote: { last: 250, changePct: 0.0103, availability: "Z" },
  results: { known: { date: "2027-01-28", session: "after", period: "Q1 2027", status: "expected", source: "Finnhub earnings calendar for AAPL", checkedAt: "2026-11-29T12:00:00.000Z", url: null }, other: null, reason: null },
  bars,
  benchmarks: [{ name: "MSCI World (IWDA)", quote: { last: 127.59, changePct: 0.014, availability: "Z" }, bars }],
  vix: { last: 23.86, changePct: -0.1097, availability: "Z" },
  movers: { label: "US major exchanges", gainers: [{ symbol: "ABC", changePct: 0.12 }], losers: [] },
};

describe("earningsWarning", () => {
  it("warns within 14 days, including today, but not after the date", () => {
    expect(earningsWarning("2026-12-13", "2026-11-29", null)).toMatch(/^Earnings in 14 days/);
    expect(earningsWarning("2026-11-29", "2026-11-29", null)).toMatch(/^Earnings today/);
    expect(earningsWarning("2026-12-14", "2026-11-29", null)).toBeNull();
    expect(earningsWarning("2026-11-28", "2026-11-29", null)).toBeNull();
  });

  it("says a provider's date is only expected", () => {
    expect(earningsWarning("2026-12-13", "2026-11-29", null, true)).toMatch(/^Earnings expected in 14 days/);
    expect(earningsWarning("2027-01-28", "2026-11-29", "2027-02-01", true)).toMatch(/^Earnings are expected before/);
  });

  it("warns when earnings fall before the act-by date", () => {
    expect(earningsWarning("2027-01-28", "2026-11-29", "2027-02-01")).toMatch(/before your act-by date/);
    expect(earningsWarning("2027-01-28", "2026-11-29", "2027-01-27")).toBeNull();
  });
});

describe("scanMarketFor and availabilityLabel", () => {
  it("maps listing exchanges to scanner markets", () => {
    expect(scanMarketFor("NASDAQ")?.location).toBe("STK.US.MAJOR");
    expect(scanMarketFor("LSEETF")?.location).toBe("STK.EU.LSE");
    expect(scanMarketFor("IBIS2")?.location).toBe("STK.EU.IBIS"); // how IB Gateway names Xetra for some ETFs
    expect(scanMarketFor("ENEXT.BE")).toBeNull();
  });

  it("labels market data availability", () => {
    expect(availabilityLabel("Z")).toBe("frozen (last close)");
    expect(availabilityLabel("RpB")).toBe("real-time");
    expect(availabilityLabel(null)).toBe("unknown");
  });
});

describe("buildEvidence", () => {
  const ev = buildEvidence(input);

  it("puts upcoming results first and keeps the facts other parts reuse", () => {
    expect(ev.items[0]).toMatchObject({ step: "results", label: "Next earnings" });
    expect(ev.items[0].value).toBe("Expected around 28/01/2027, after market · in 60 days · Q1 2027");
    expect(ev.items[0].source).toMatch(/^Finnhub/);
    expect(ev.facts).toMatchObject({ nextEarningsSource: "Finnhub earnings calendar for AAPL", nextEarningsExpected: true });
    expect(ev.facts.nextEarnings).toBe("2027-01-28");
    expect(ev.facts.last).toBe(250);
    expect(ev.facts.atr).toBeCloseTo(2, 5); // every bar spans 2 and moves 0.5
  });

  it("states facts with sources, without verdicts", () => {
    const labels = ev.items.map((i) => i.label);
    expect(labels).toEqual([
      "Next earnings",
      "MSCI World (IWDA)",
      "VIX",
      "Top gainers, US major exchanges",
      "Top losers, US major exchanges",
      "Last price",
      "Moving averages",
      "RSI (14)",
      "ATR (14)",
      "52-week range",
      "Volume vs 20-day average",
    ]);
    expect(ev.items.every((i) => i.source !== "")).toBe(true);
    expect(ev.items.find((i) => i.label === "RSI (14)")?.value).toBe("100,0");
    expect(ev.items.find((i) => i.label === "Top losers, US major exchanges")?.value).toBe("none reported");
    expect(ev.items.find((i) => i.label === "Last price")?.source).toBe("IBKR snapshot, frozen (last close)");
  });

  it("says why there is no earnings date", () => {
    const stock = buildEvidence({ ...input, results: { known: null, other: null, reason: "Finnhub covers US listings only" } });
    expect(stock.items[0]).toMatchObject({ label: "Next earnings", value: "Not available", source: "Finnhub covers US listings only" });
    expect(stock.facts.nextEarnings).toBeNull();
    expect(stock.facts.nextEarningsSource).toBeUndefined();
  });

  it("skips earnings for an ETF and says when history is missing", () => {
    const etf = buildEvidence({ ...input, instrument: { ...input.instrument, type: "ETF" }, bars: [], movers: null });
    expect(etf.items[0].value).toBe("Not applicable to an ETF");
    expect(etf.facts.nextEarnings).toBeNull();
    expect(etf.items.map((i) => i.label)).toContain("Price history");
    expect(etf.items.find((i) => i.label === "Top movers")?.value).toMatch(/doesn't cover NASDAQ/);
  });
});

describe("chartSeries", () => {
  it("returns the last year of closes and only the averages that have warmed up", () => {
    const [close, ema20, , ema200] = chartSeries(bars);
    expect(close.points).toHaveLength(252);
    expect(ema20.points).toHaveLength(252);
    expect(ema200.points).toHaveLength(101); // first EMA 200 value is bar 199 of 300
  });
});

describe("toQuote", () => {
  const q = { conId: 1, last: 102, close: 100, bid: null, ask: null, dataType: "delayed" as const };

  it("computes today's change against the previous close and keeps the data type", () => {
    expect(toQuote(q)).toEqual({ last: 102, changePct: expect.closeTo(0.02, 10), availability: "D" });
    expect(toQuote({ ...q, dataType: "delayed-frozen" })?.availability).toBe("Y");
    expect(availabilityLabel(toQuote({ ...q, dataType: "frozen" })!.availability)).toBe("frozen (last close)");
  });

  it("falls back to the close without a last price, and has no change then", () => {
    expect(toQuote({ ...q, last: null })).toMatchObject({ last: 100, changePct: null });
    expect(toQuote({ ...q, last: null, close: null, dataType: null })).toEqual({ last: null, changePct: null, availability: null });
    expect(toQuote(undefined)).toBeNull();
  });
});
