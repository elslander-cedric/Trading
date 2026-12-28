import { afterEach, expect, it, vi } from "vitest";
import { addMonths, filterDay, firstWeek, isMonth, isWeek, lastDay, lastWeek, loadOrder, marketDay, monthWeekDays, monthWeeks, ownFirst, parseSymbolNames, startDay, weekdays } from "./market";
import { parseFinnhubCalendar } from "./results";

vi.mock("server-only", () => ({}));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  (globalThis as { __finnhubMarket?: Map<string, unknown> }).__finnhubMarket?.clear();
});

// Made-up rows in Finnhub's documented shape: real answers may not be published.
const row = (symbol: string, revenueEstimate: number | null, date = "2027-01-28") => ({ symbol, date, hour: "amc", quarter: 1, year: 2027, epsActual: null, revenueEstimate });

it("starts on this week's Monday, or next week's on a weekend, and refuses other weeks", () => {
  expect(firstWeek("2026-12-28")).toBe("2026-12-28");
  expect(firstWeek("2027-01-01")).toBe("2026-12-28");
  expect(firstWeek("2027-01-02")).toBe("2027-01-04");
  expect(firstWeek("2027-01-03")).toBe("2027-01-04");
  expect(weekdays("2026-12-28").at(-1)).toBe("2027-01-01");
  expect(isWeek("2027-01-04", "2026-12-30")).toBe(true);
  expect(isWeek(lastWeek("2026-12-30"), "2026-12-30")).toBe(true);
  for (const bad of ["2027-01-05", "2026-12-21", "2028-01-03", "x", null]) expect(isWeek(bad, "2026-12-30")).toBe(false);
});

it("orders by expected revenue and hides companies without an estimate until asked or searched", () => {
  const names = parseSymbolNames([{ symbol: "BIG", description: "BIG INC" }, { symbol: "TINY", description: "Small Shell Corp" }, null]);
  const day = marketDay(parseFinnhubCalendar({ earningsCalendar: [row("TINY", null), row("MID", 5), row("BIG", 9), row("BIG", 9), row("LATER", 99, "2027-01-29")] }), "2027-01-28", names);
  expect(day.map((r) => r.symbol)).toEqual(["BIG", "MID", "TINY"]);
  expect(filterDay(day, "", false).map((r) => r.symbol)).toEqual(["BIG", "MID"]);
  expect(filterDay(day, "", true)).toHaveLength(3);
  expect(filterDay(day, "shell", false).map((r) => r.symbol)).toEqual(["TINY"]);
});

it("splits a month into weeks, leaving out other months' days and those past the last day known", () => {
  expect(monthWeeks("2027-01")).toEqual(["2026-12-28", "2027-01-04", "2027-01-11", "2027-01-18", "2027-01-25"]);
  expect(monthWeeks("2027-05")[0]).toBe("2027-05-03"); // 1 May is a Saturday
  expect(monthWeeks("2027-02")).toHaveLength(4); // exactly four weeks
  expect(monthWeekDays("2027-01", "2026-12-28", "2026-12-28")).toEqual(["2027-01-01"]);
  expect(lastDay("2026-12-28")).toBe("2027-04-27");
  expect(monthWeekDays("2027-04", "2027-04-26", "2026-12-28")).toEqual(["2027-04-26", "2027-04-27"]);
  expect(addMonths("2026-12", 1)).toBe("2027-01");
  expect(addMonths("2027-01", -1)).toBe("2026-12");
});

it("loads this week first, then later weeks, then the weeks already gone", () => {
  expect(loadOrder("2027-01", "2027-01-13")).toEqual(["2027-01-11", "2027-01-18", "2027-01-25", "2026-12-28", "2027-01-04"]);
  expect(loadOrder("2027-04", "2026-12-20")).toEqual(["2027-03-29", "2027-04-05", "2027-04-12", "2027-04-19"]);
});

it("opens the month of today, or of next Monday on a weekend, up to the last day known", () => {
  expect(startDay("2026-12-30")).toBe("2026-12-30");
  expect(startDay("2027-01-30")).toBe("2027-02-01");
  expect(isMonth("2027-01", "2027-01-30")).toBe(false);
  expect(["2026-12", "2027-04"].every((m) => isMonth(m, "2026-12-28"))).toBe(true);
  for (const bad of ["2026-11", "2027-05", "2027-13", "x", null]) expect(isMonth(bad, "2026-12-28")).toBe(false);
});

it("puts the user's own Stocks first, also without an estimate, unless a search leaves them out", () => {
  const day = marketDay(parseFinnhubCalendar({ earningsCalendar: [row("BIG", 9), row("MID", 5), row("OWN", null), row("TINY", null)] }), "2027-01-28", new Map());
  const own = new Set(["OWN", "MID"]);
  expect(ownFirst(day, "", false, own).map((r) => r.symbol)).toEqual(["MID", "OWN", "BIG"]);
  expect(ownFirst(day, "", true, own).map((r) => r.symbol)).toEqual(["MID", "OWN", "BIG", "TINY"]);
  expect(ownFirst(day, "bi", false, own).map((r) => r.symbol)).toEqual(["BIG"]);
});

it("asks per day, caches answers, and keeps the other days when one fails", async () => {
  vi.stubEnv("FINNHUB_API_KEY", "test-key");
  const fetch = vi.fn(async (url: string) => {
    if (url.includes("stock/symbol")) return new Response("", { status: 403 });
    if (url.includes("from=2027-01-26")) return new Response("", { status: 429 });
    return Response.json({ earningsCalendar: [row("BIG", 9)] });
  });
  vi.stubGlobal("fetch", fetch);
  const { loadUsWeek } = await import("./market-gather");
  const week = await loadUsWeek("2027-01-25");
  expect(week).toMatchObject({ state: "ok", hasNames: false });
  if (week.state !== "ok") return;
  expect(week.days.map((d) => (d.state === "ok" ? d.rows.length : d.message))).toEqual([0, "Finnhub's request limit is reached, try again in a minute", 0, 1, 0]);
  expect(week.days.map((d) => d.state === "error" && d.limited)).toEqual([false, true, false, false, false]);
  await loadUsWeek("2027-01-25");
  expect(fetch).toHaveBeenCalledTimes(6);
});

it("finds a ticker's next date, and asks nothing without a key", async () => {
  const fetch = vi.fn(async () => Response.json({ earningsCalendar: [row("BIG", 9)] }));
  vi.stubGlobal("fetch", fetch);
  const { findUsResults, loadUsWeek } = await import("./market-gather");
  vi.stubEnv("FINNHUB_API_KEY", "");
  expect(await loadUsWeek("2027-01-25")).toEqual({ state: "noKey" });
  expect(fetch).not.toHaveBeenCalled();
  vi.stubEnv("FINNHUB_API_KEY", "test-key");
  const now = new Date("2026-12-28T12:00:00Z");
  expect(await findUsResults("BIG", now)).toEqual({ state: "found", symbol: "BIG", date: "2027-01-28" });
  expect(await findUsResults("NONE", now)).toEqual({ state: "none", symbol: "NONE" });
});
