import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DAILY_LIMIT, dueSymbols, emptyLookups, europeanSymbol, sameCompany, type Lookup } from "./european";

vi.mock("server-only", () => ({}));

const now = new Date("2026-12-29T12:00:00Z");
const today = "2026-12-29";
const stock = (symbol: string, name = `${symbol} NV`, exchange = "ENEXT.BE") => ({ conid: 1, symbol, name, exchange });
// Made-up rows in the documented shape.
const row = (symbol: string, report_date: string, more: object = {}) => ({ symbol, name: symbol.split(".")[0], report_date, announce_time: "BMO", confirmed: true, fiscal_period: "Q4 2026", ...more });
const answer = (data: object[], not_found: string[] = [], daily_used = data.length) => Response.json({ data, not_found, usage: { daily_used } });

it("maps IBKR's exchanges to the provider's tickers", () => {
  expect(europeanSymbol(stock("KBC"))).toBe("KBC.BR");
  expect(europeanSymbol(stock("SIE", "", "IBIS"))).toBe("SIE.XETRA");
  expect(europeanSymbol(stock("VOD", "", "LSE"))).toBeNull();
});

it("tells companies apart by more than their legal form", () => {
  expect(sameCompany("KBC GROUP NV", "KBC Groupe NV")).toBe(true);
  expect(sameCompany("L'OREAL", "L'Oréal S.A.")).toBe(true);
  expect(sameCompany("ING GROEP NV", "KBC Groep N.V.")).toBe(false);
});

it("asks for new tickers first, then the oldest, skips fresh ones and stays within the day's limit", () => {
  const at = (checkedAt: string, date: string | null = "2027-02-11"): Lookup => ({ checkedAt: `${checkedAt}T08:00:00Z`, name: "x", date, session: null });
  const lookups = { ...emptyLookups(), symbols: { FRESH: at("2026-12-28"), OLD: at("2026-12-20"), OLDER: at("2026-12-10"), PASSED: at("2026-12-27", "2026-12-28") } };
  expect(dueSymbols(lookups, ["FRESH", "OLD", "OLDER", "PASSED", "NEW", "NEW"], today)).toEqual(["NEW", "OLDER", "OLD", "PASSED"]);
  expect(dueSymbols({ ...lookups, usage: { day: today, used: DAILY_LIMIT - 1 } }, ["OLD", "NEW"], today)).toEqual(["NEW"]);
  expect(dueSymbols({ ...lookups, usage: { day: "2026-12-28", used: DAILY_LIMIT } }, ["NEW"], today)).toEqual(["NEW"]);
});

describe("lookups", () => {
  let dir: string;
  beforeEach(async () => {
    vi.resetModules();
    delete (globalThis as { __globalEarnings?: unknown }).__globalEarnings;
    dir = await mkdtemp(path.join(os.tmpdir(), "european-"));
    vi.stubEnv("TRADING_CACHE_DIR", dir);
    vi.stubEnv("GLOBAL_EARNINGS_API_KEY", "test-key");
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    await rm(dir, { recursive: true });
  });
  const load = async (reply: () => Response) => {
    const fetch = vi.fn(async (...[]: [url: string, init: RequestInit]) => reply());
    vi.stubGlobal("fetch", fetch);
    return { fetch, ...(await import("./european-gather")) };
  };

  it("asks for a list once, keeps it across a restart, and ignores the flag and the period", async () => {
    const reply = () => answer([row("KBC.BR", "2027-02-11"), row("ENGI.PA", "2027-03-04", { announce_time: "DMT" }), row("ABC.BR", "2027-02-01", { name: "Other Company" })], ["NONE.BR"], 4);
    const first = await load(reply);
    const engie = stock("ENGI", "ENGIE", "SBF");
    await Promise.all([1, 2].map(() => first.prepareEuropean([stock("KBC"), { ...engie, name: "ENGI" }, stock("ABC"), stock("NONE")], now)));
    expect(first.fetch).toHaveBeenCalledTimes(1);
    const [url, init] = first.fetch.mock.calls[0];
    expect(url).toContain("symbols=KBC.BR%2CENGI.PA%2CABC.BR%2CNONE.BR");
    expect(url).not.toContain("test-key");
    expect(init.headers).toEqual({ "X-API-KEY": "test-key" });

    vi.resetModules();
    delete (globalThis as { __globalEarnings?: unknown }).__globalEarnings;
    const second = await load(reply);
    expect(await second.europeanResults(stock("KBC"), now)).toEqual({
      state: "ok",
      result: { date: "2027-02-11", session: "before", period: null, status: "expected", source: "Global Earnings API for KBC.BR", checkedAt: now.toISOString(), url: null },
    });
    expect(await second.europeanResults({ ...engie, name: "ENGI" }, now)).toMatchObject({ result: { session: null } });
    expect(await second.europeanResults(stock("ABC"), now)).toMatchObject({ state: "none", reason: expect.stringMatching(/another name.*Other Company/) });
    expect(await second.europeanResults(stock("NONE"), now)).toMatchObject({ reason: expect.stringMatching(/doesn't cover/) });
    expect(second.fetch).not.toHaveBeenCalled();
    expect(await readFile(path.join(dir, "global-earnings.json"), "utf8")).not.toContain("confirmed");
  });

  it("stops for the day when the limit is used up elsewhere, and for a few minutes after a failure", async () => {
    let reply = () => new Response("", { status: 500 });
    const { fetch, europeanResults } = await load(() => reply());
    expect(await europeanResults(stock("KBC"), now)).toEqual({ state: "error", message: "Global Earnings API returned HTTP 500" });
    await europeanResults(stock("KBC"), now);
    expect(fetch).toHaveBeenCalledTimes(1);
    reply = () => Response.json({ error: { code: "daily_limit_exceeded" } }, { status: 429 });
    const later = new Date(now.getTime() + 6 * 60_000);
    expect(await europeanResults(stock("KBC"), later)).toMatchObject({ state: "none", reason: expect.stringMatching(/used up/) });
    await europeanResults(stock("UCB"), later);
    expect(fetch).toHaveBeenCalledTimes(2);
    reply = () => answer([row("KBC.BR", "2027-02-11")]);
    expect(await europeanResults(stock("KBC"), new Date("2026-12-30T00:01:00Z"))).toMatchObject({ state: "ok" });
  });

  it("doesn't ask again when the cache can't be written", async () => {
    vi.stubEnv("TRADING_CACHE_DIR", "/dev/null/nowhere");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { fetch, europeanResults } = await load(() => answer([row("KBC.BR", "2027-02-11")]));
    expect(await europeanResults(stock("KBC"), now)).toMatchObject({ state: "ok" });
    expect(await europeanResults(stock("KBC"), now)).toMatchObject({ state: "ok" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("asks nothing without a key or for an exchange the app doesn't map", async () => {
    const { fetch, europeanResults, prepareEuropean } = await load(() => answer([]));
    expect(await europeanResults(stock("VOD", "VODAFONE", "LSE"), now)).toBeNull();
    vi.stubEnv("GLOBAL_EARNINGS_API_KEY", "");
    await prepareEuropean([stock("KBC")], now);
    expect(await europeanResults(stock("KBC"), now)).toMatchObject({ state: "none", reason: expect.stringMatching(/not set up/) });
    expect(fetch).not.toHaveBeenCalled();
  });
});
