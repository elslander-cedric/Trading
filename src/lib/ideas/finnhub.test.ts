import { afterEach, describe, expect, it, vi } from "vitest";
import { COMPANY_SHOWN_MAX, finnhubEvidence, finnhubSymbol, parseFinnhub } from "./finnhub";

vi.mock("server-only", () => ({}));

const now = new Date("2026-12-28T12:00:00Z");
const at = (iso: string) => Date.parse(iso) / 1000;
// Made-up rows in Finnhub's documented shape: real answers may not be published.
const row = (iso: string, headline: string, url: unknown = "https://example.com/a") => ({ datetime: at(iso), headline, source: "Example Wire", url, summary: "dropped" });

describe("finnhubSymbol", () => {
  it("uses US tickers and the US listing of mapped European ones, and nothing else", () => {
    expect(finnhubSymbol({ conid: 265598, symbol: "AAPL", exchange: "NASDAQ" })).toBe("AAPL");
    expect(finnhubSymbol({ conid: 1, symbol: "BRK B", exchange: "NYSE" })).toBe("BRK.B");
    expect(finnhubSymbol({ conid: 117589399, symbol: "ASML", exchange: "AEB" })).toBe("ASML");
    expect(finnhubSymbol({ conid: 917964, symbol: "KBC", exchange: "ENEXT.BE" })).toBeNull();
  });
});

describe("parseFinnhub", () => {
  it("sorts newest first, drops repeats and unusable rows, and keeps only web links", () => {
    const parsed = parseFinnhub([row("2026-12-27T08:00:00Z", "Old"), row("2026-12-28T08:00:00Z", "New", "javascript:alert(1)"), row("2026-12-26T08:00:00Z", "Old"), { headline: "No time" }, null]);
    expect(parsed).toEqual([
      { time: "2026-12-28T08:00:00.000Z", headline: "New", publisher: "Example Wire", url: null },
      { time: "2026-12-27T08:00:00.000Z", headline: "Old", publisher: "Example Wire", url: "https://example.com/a" },
    ]);
    expect(() => parseFinnhub({ error: "x" })).toThrow();
  });
});

describe("finnhubEvidence", () => {
  it("names Finnhub, the ticker and the publisher, keeps the window and caps the list", () => {
    const many = Array.from({ length: COMPANY_SHOWN_MAX + 2 }, (_, i) => row(`2026-12-27T${String(i).padStart(2, "0")}:00:00Z`, `H${i}`));
    const items = finnhubEvidence({
      now,
      timeZone: "UTC",
      market: { state: "ok", headlines: parseFinnhub([row("2026-12-26T08:00:00Z", "Too old")]) },
      company: { symbol: "AAPL", outcome: { state: "ok", headlines: parseFinnhub(many) } },
    });
    expect(items[0]).toMatchObject({ step: "market", value: "None reported" });
    expect(items[1]).toEqual({ step: "news", label: "27/12/2026, 11:00", value: "H11", source: "Finnhub company news for AAPL, Example Wire", asOf: "2026-12-27T11:00:00.000Z", url: "https://example.com/a" });
    expect(items.at(-1)?.value).toBe("2 more not shown");
    expect(items).toHaveLength(COMPANY_SHOWN_MAX + 2);
    expect(items.every((i) => i.source.startsWith("Finnhub"))).toBe(true);
  });

  it("says when there is no key, and leaves the News step alone without a US listing", () => {
    const items = finnhubEvidence({ now, market: { state: "noKey" }, company: null });
    expect(items).toHaveLength(1);
    expect(items[0].value).toContain("FINNHUB_API_KEY");
  });
});

describe("gatherFinnhubEvidence", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  const apple = { conid: 265598, symbol: "AAPL", name: "APPLE INC", exchange: "NASDAQ", currency: "USD", type: "Stock" as const };

  it("sends nothing without a key", async () => {
    vi.stubEnv("FINNHUB_API_KEY", "");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const { gatherFinnhubEvidence } = await import("./finnhub-gather");
    expect(await gatherFinnhubEvidence(apple, now)).toHaveLength(2);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps the key out of the URL and turns a refusal into Evidence", async () => {
    vi.stubEnv("FINNHUB_API_KEY", "test-key");
    const fetch = vi.fn(async (...[]: [url: string, init: RequestInit]) => new Response("", { status: 401 }));
    vi.stubGlobal("fetch", fetch);
    const { gatherFinnhubEvidence } = await import("./finnhub-gather");
    const items = await gatherFinnhubEvidence(apple, now);
    expect(items.map((i) => i.value)).toEqual(Array(2).fill("Not available: Finnhub refused the API key"));
    const urls = fetch.mock.calls.map(([url]) => url);
    expect(urls).toContain("https://finnhub.io/api/v1/company-news?symbol=AAPL&from=2026-12-21&to=2026-12-28");
    expect(urls.join()).not.toContain("test-key");
    expect(fetch.mock.calls[0][1].headers).toEqual({ "X-Finnhub-Token": "test-key" });
  });
});
