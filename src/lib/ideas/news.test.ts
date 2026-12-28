import { describe, expect, it } from "vitest";
import { NEWS_CHECKS, NEWS_SHOWN_MAX, newsEvidence, splitProviders, usNewsListing } from "./news";

const now = new Date("2026-12-18T12:00:00Z");
const allThree = [
  { code: "BRFG", name: "Briefing.com General Market Columns" },
  { code: "BRFUPDN", name: "Briefing.com Analyst Actions" },
  { code: "DJNL", name: "Dow Jones Newsletters" },
];
const [analysts, news] = NEWS_CHECKS;
const headline = (time: string | null, provider: string, text: string) => ({ time, provider, articleId: `${provider}$1`, headline: text });

describe("NEWS_CHECKS", () => {
  it("asks Briefing.com Analyst Actions for 90 days and the columns and newsletters for 7", () => {
    expect(analysts).toMatchObject({ step: "analysts", days: 90, providers: ["BRFUPDN"] });
    expect(news).toMatchObject({ step: "news", days: 7, providers: ["BRFG", "DJNL"] });
  });
});

describe("splitProviders", () => {
  it("requests only the providers the account has", () => {
    expect(splitProviders(news, allThree)).toEqual({ requested: ["BRFG", "DJNL"], missing: [] });
    expect(splitProviders(news, [allThree[0]])).toEqual({ requested: ["BRFG"], missing: ["DJNL"] });
    expect(splitProviders(analysts, [])).toEqual({ requested: [], missing: ["BRFUPDN"] });
  });
});

describe("usNewsListing", () => {
  it("uses the NASDAQ listing for ASML in Amsterdam and Frankfurt", () => {
    expect(usNewsListing(117589399)?.conid).toBe(117902840);
    expect(usNewsListing(634508953)?.conid).toBe(117902840);
  });

  it("leaves every other contract on its own listing", () => {
    expect(usNewsListing(117902840)).toBeNull(); // ASML on NASDAQ itself
    expect(usNewsListing(917964)).toBeNull(); // KBC
  });
});

describe("newsEvidence", () => {
  it("names the other listing in the source", () => {
    const outcome = { state: "ok" as const, missing: [], result: { headlines: [headline("2026-12-07T18:04:26Z", "BRFUPDN", "New Street upgraded ASML (ASML) to Buy")], hasMore: false } };
    const items = newsEvidence({ now, providers: allThree, results: [{ check: analysts, outcome }], listing: usNewsListing(117589399) });
    expect(items[0].source).toBe("IBKR news, Briefing.com Analyst Actions (BRFUPDN), for ASML on NASDAQ");
  });

  it("lists headlines newest first with their provider and time, and drops any outside the window", () => {
    const items = newsEvidence({
      now,
      providers: allThree,
      timeZone: "UTC",
      results: [
        {
          check: analysts,
          outcome: {
            state: "ok",
            missing: [],
            result: {
              hasMore: false,
              headlines: [
                headline("2026-11-04T11:36:08Z", "BRFUPDN", "DZ Bank downgraded Apple (AAPL) to Sell with target $300"),
                headline("2026-11-11T12:26:23Z", "BRFUPDN", "China Renaissance upgraded Apple (AAPL) to Buy with target $425"),
                headline("2026-04-28T13:19:26Z", "BRFUPDN", "Too old"),
              ],
            },
          },
        },
      ],
    });
    expect(items.map((i) => i.value)).toEqual([
      "China Renaissance upgraded Apple (AAPL) to Buy with target $425",
      "DZ Bank downgraded Apple (AAPL) to Sell with target $300",
    ]);
    expect(items[0]).toEqual({
      step: "analysts",
      label: "11/11/2026, 12:26",
      value: "China Renaissance upgraded Apple (AAPL) to Buy with target $425",
      source: "IBKR news, Briefing.com Analyst Actions (BRFUPDN)",
      asOf: "2026-11-11T12:26:23Z",
    });
  });

  it("says when there are none, and which providers the account lacks", () => {
    const items = newsEvidence({
      now,
      providers: [allThree[0]],
      results: [
        { check: news, outcome: { state: "ok", missing: ["DJNL"], result: { headlines: [], hasMore: false } } },
        { check: analysts, outcome: { state: "ok", missing: ["BRFUPDN"], result: null } },
      ],
    });
    expect(items.map(({ step, label, value }) => ({ step, label, value }))).toEqual([
      { step: "news", label: "Dow Jones Newsletters", value: "Not available on this account" },
      { step: "news", label: "Headlines, last 7 days", value: "None reported" },
      { step: "analysts", label: "Briefing.com Analyst Actions", value: "Not available on this account" },
    ]);
    expect(items[1].source).toBe("IBKR news, Briefing.com General Market Columns (BRFG)");
    const both = newsEvidence({ now, providers: allThree, results: [{ check: news, outcome: { state: "ok", missing: [], result: { headlines: [], hasMore: false } } }] });
    expect(both[0].source).toBe("IBKR news, Briefing.com General Market Columns (BRFG); Dow Jones Newsletters (DJNL)");
  });

  it("caps the list and says how many more there were", () => {
    const many = Array.from({ length: NEWS_SHOWN_MAX + 3 }, (_, i) => headline(`2026-12-17T${String(i).padStart(2, "0")}:00:00Z`, "BRFG", `H${i}`));
    const items = newsEvidence({ now, providers: allThree, results: [{ check: news, outcome: { state: "ok", missing: [], result: { headlines: many, hasMore: false } } }] });
    expect(items).toHaveLength(NEWS_SHOWN_MAX + 1);
    expect(items[0].value).toBe(`H${NEWS_SHOWN_MAX + 2}`);
    expect(items[NEWS_SHOWN_MAX].value).toBe("3 more not shown");
  });

  it("turns a failure into one item per step instead of failing the checklist", () => {
    const outcome = { state: "error" as const, message: "the backend is not running" };
    const items = newsEvidence({ now, providers: [], results: NEWS_CHECKS.map((check) => ({ check, outcome })) });
    expect(items.map((i) => [i.step, i.label, i.value])).toEqual([
      ["analysts", "Analyst actions, last 90 days", "Not available: the backend is not running"],
      ["news", "Headlines, last 7 days", "Not available: the backend is not running"],
    ]);
  });
});
