import { expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const contract = (conId: number, secType: string, more: object = {}) => ({ conId, symbol: `S${conId}`, name: `Name ${conId}`, secType, exchange: "ENEXT.BE", currency: "EUR", stockType: "COMMON", underConId: null, ...more });
const known = new Map([contract(1, "STK"), contract(2, "STK", { stockType: "ETF" }), contract(3, "OPT", { underConId: 10 }), contract(4, "OPT", { underConId: 11 }), contract(5, "OPT", { underConId: 1 }), contract(10, "STK"), contract(11, "IND")].map((c) => [c.conId, c]));

vi.mock("../backend/client", () => ({ contractDetails: vi.fn(async (ids: number[]) => ids.flatMap((id) => known.get(id) ?? [])) }));
vi.mock("../portfolio/load-backend", () => ({
  loadPortfolioFromBackend: async () => ({
    state: "ok",
    portfolio: { positions: [1, 2, 3, 4, 5, 6].map((conid) => ({ conid, symbol: `P${conid}`, quantity: 1, kind: conid < 3 ? "stock-or-etf" : "option" })).concat({ conid: 7, symbol: "SOLD", quantity: 0, kind: "stock-or-etf" }) },
  }),
}));
vi.mock("../ideas/store", () => ({ listIdeas: async () => [{ state: "draft", actBy: null, instrument: { conid: 10, symbol: "S10", name: "Name 10", exchange: "ENEXT.BE", currency: "EUR", type: "Stock" } }, { state: "dropped", actBy: null, instrument: { conid: 12, type: "Stock" } }] }));
const prepared = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("./european-gather", () => ({ prepareEuropean: prepared }));
const followed = (conid: number) => ({ conid, symbol: `S${conid}`, name: `Name ${conid}`, exchange: "ENEXT.BE", currency: "EUR", type: "Stock" });
vi.mock("./store", () => ({ listFollowed: async () => [followed(1), followed(20)] }));
vi.mock("./gather", () => ({ resultsFor: async () => ({ known: null, other: null, reason: "none" }) }));

it("lists held Stocks, the Stocks behind Options, open ideas and followed Stocks once each, and names what it can't place", async () => {
  const { loadUpcomingResults } = await import("./load");
  const { rows, etfs, notes } = await loadUpcomingResults();
  expect(rows.map((r) => [r.conid, r.reasons])).toEqual([
    [1, ["Position", "Option", "Followed"]],
    [10, ["Option", "Trade Idea"]],
    [20, ["Followed"]],
  ]);
  expect(prepared).toHaveBeenCalledTimes(1);
  expect(etfs).toBe(1);
  expect(notes).toEqual(["IBKR gave no contract details for P6, so they are left out."]); // the index Option (4) and the sold Position (7) are not mentioned
});
