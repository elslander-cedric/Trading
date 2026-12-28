import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mergeInterests, nextFromCalendar, parseEntered, parseFinnhubCalendar, resolveResults, resultsWhen, sortRows, type ResultsDate } from "./results";
import { enteredDate, follow, listFollowed, removeEnteredDate, saveEnteredDate, unfollow } from "./store";

vi.mock("server-only", () => ({}));

const today = "2026-12-28";
const now = new Date(`${today}T12:00:00Z`);
const finnhub: ResultsDate = { date: "2027-01-28", session: "after", period: "Q1 2027", status: "expected", source: "Finnhub earnings calendar for AAPL", checkedAt: now.toISOString(), url: null };
const entered: ResultsDate = { ...finnhub, date: "2027-01-27", period: null, status: "entered", source: "Entered by you" };
// Made-up rows in Finnhub's documented shape: real answers may not be published.
const row = (date: string, more: object = {}) => ({ symbol: "AAPL", date, hour: "amc", quarter: 1, year: 2027, epsActual: null, epsEstimate: 1, ...more });

describe("Finnhub's calendar", () => {
  it("finds the next date not yet published, for that symbol only", () => {
    const rows = parseFinnhubCalendar({
      earningsCalendar: [row("2027-04-29", { quarter: 2 }), row("2027-01-28"), row("2026-12-28", { epsActual: 2 }), row("2026-12-01"), row("2027-01-02", { symbol: "MSFT" }), row("2027-02-30"), null],
    });
    expect(nextFromCalendar(rows, "AAPL", today)).toMatchObject({ date: "2027-01-28", session: "after", period: "Q1 2027" });
    expect(nextFromCalendar(rows, "KO", today)).toBeNull();
    expect(() => parseFinnhubCalendar({ error: "x" })).toThrow();
  });
});

describe("resolveResults", () => {
  it("prefers the user's date and shows a provider's only when it differs", () => {
    expect(resolveResults(entered, { state: "ok", result: finnhub }, today)).toEqual({ known: entered, other: finnhub, reason: null });
    expect(resolveResults({ ...entered, date: finnhub.date }, { state: "ok", result: finnhub }, today).other).toBeNull();
  });

  it("drops a date that has passed, and says why there is none", () => {
    const past = { ...entered, date: "2026-12-27" };
    expect(resolveResults(past, { state: "ok", result: finnhub }, today).known).toBe(finnhub);
    expect(resolveResults(past, { state: "none", reason: "Not covered" }, today).reason).toMatch(/has passed.*Not covered/);
    expect(resolveResults(null, { state: "error", message: "Down" }, today).reason).toBe("Down");
  });
});

it("words an expected date as an estimate and an entered one as a date", () => {
  expect(resultsWhen(finnhub, today)).toBe("Expected around 28/01/2027, after market · in 31 days · Q1 2027");
  expect(resultsWhen({ ...entered, date: "2026-12-29", session: null }, today)).toBe("29/12/2026 · tomorrow");
});

it("merges reasons per Stock, counts ETFs and puts missing dates last", () => {
  const stock = { conid: 1, symbol: "AAPL", name: "Apple", exchange: "NASDAQ", type: "Stock" as const };
  const { companies, etfs } = mergeInterests([
    { ...stock, reason: "Position" },
    { ...stock, reason: "Option" },
    { ...stock, reason: "Option" },
    { ...stock, conid: 2, symbol: "AAA", reason: "Trade Idea" },
    { ...stock, conid: 3, type: "ETF", reason: "Position" },
  ]);
  expect(etfs).toBe(1);
  expect(companies[0].reasons).toEqual(["Position", "Option"]);
  const none = { known: null, other: null, reason: "x" };
  expect(sortRows([{ ...companies[1], ...none }, { ...companies[0], ...none, known: finnhub }]).map((r) => r.symbol)).toEqual(["AAPL", "AAA"]);
});

it("checks what the user enters", () => {
  expect(parseEntered({ date: "2027-02-25", session: "before", url: " https://example.com/ir " }, today)).toEqual({
    ok: true,
    fields: { date: "2027-02-25", session: "before", url: "https://example.com/ir" },
  });
  for (const bad of [null, { date: "2027-02-30" }, { date: "2026-12-27" }, { date: "2030-01-01" }, { date: "2027-02-25", url: "javascript:alert(1)" }]) {
    expect(parseEntered(bad, today).ok).toBe(false);
  }
});

describe("with a data folder", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "results-"));
    vi.stubEnv("TRADING_DATA_DIR", dir);
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    (globalThis as { __finnhubResults?: Map<string, unknown> }).__finnhubResults?.clear();
    await rm(dir, { recursive: true });
  });

  it("saves, reads and removes an entered date, and refuses a bad id", async () => {
    await saveEnteredDate(42, { date: "2027-02-25", session: null, url: null }, now);
    expect(await enteredDate(42)).toMatchObject({ date: "2027-02-25", status: "entered", checkedAt: now.toISOString() });
    await removeEnteredDate(42);
    expect(await enteredDate(42)).toBeNull();
    await expect(enteredDate(Number("../x"))).rejects.toThrow();
  });

  it("follows and stops following a Stock, keeping its entered date", async () => {
    expect(await listFollowed()).toEqual([]);
    const kbc = { conid: 42, symbol: "KBC", name: "KBC GROUP NV", exchange: "ENEXT.BE", currency: "EUR", type: "Stock" as const };
    await saveEnteredDate(42, { date: "2027-02-11", session: null, url: null }, now);
    await follow(kbc, now);
    await follow(kbc, now);
    expect(await listFollowed()).toEqual([kbc]);
    await unfollow(42);
    expect(await listFollowed()).toEqual([]);
    expect(await enteredDate(42)).not.toBeNull();
  });

  it("asks Finnhub once for US listings and never for others", async () => {
    vi.stubEnv("FINNHUB_API_KEY", "test-key");
    vi.stubEnv("GLOBAL_EARNINGS_API_KEY", "");
    const fetch = vi.fn(async (...[]: [url: string, init: RequestInit]) => Response.json({ earningsCalendar: [row("2027-01-28")] }));
    vi.stubGlobal("fetch", fetch);
    const { resultsFor } = await import("./gather");
    const apple = { conid: 265598, symbol: "AAPL", name: "APPLE INC", exchange: "NASDAQ" };
    expect((await resultsFor(apple, now)).known).toMatchObject({ date: "2027-01-28", status: "expected", source: "Finnhub earnings calendar for AAPL" });
    await resultsFor(apple, now);
    expect((await resultsFor({ conid: 917964, symbol: "KBC", name: "KBC GROUP NV", exchange: "ENEXT.BE" }, now)).reason).toMatch(/Global Earnings API is not set up/);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toBe("https://finnhub.io/api/v1/calendar/earnings?from=2026-12-28&to=2027-04-27&symbol=AAPL");
  });
});
