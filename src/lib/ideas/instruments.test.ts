import { describe, expect, it } from "vitest";
import type { BackendInstrument } from "../backend/market";
import { toInstruments } from "./instruments";

const contract = (over: Partial<BackendInstrument>): BackendInstrument => ({
  conId: 1,
  symbol: "ASML",
  name: "ASML HOLDING NV",
  secType: "STK",
  exchange: "AEB",
  currency: "EUR",
  stockType: "COMMON",
  industry: "Technology",
  category: "Semiconductors",
  underConId: null,
  isin: null,
  ...over,
});

describe("toInstruments", () => {
  it("maps Stocks and ETFs in the backend's order and leaves out the rest", () => {
    const contracts = [
      contract({ conId: 2, symbol: "IWDA", name: "ISHARES CORE MSCI WORLD", stockType: "ETF" }),
      contract({ conId: 1 }),
      contract({ conId: 1 }),
      contract({ conId: 3, symbol: "VIX", secType: "IND", exchange: "CBOE", currency: "USD", stockType: null }),
      contract({ conId: 4, symbol: "O", name: "", exchange: "NYSE", currency: "USD", stockType: "REIT" }),
    ];
    expect(toInstruments(contracts)).toEqual([
      { conid: 2, symbol: "IWDA", name: "ISHARES CORE MSCI WORLD", exchange: "AEB", currency: "EUR", type: "ETF" },
      { conid: 1, symbol: "ASML", name: "ASML HOLDING NV", exchange: "AEB", currency: "EUR", type: "Stock" },
      { conid: 4, symbol: "O", name: "O", exchange: "NYSE", currency: "USD", type: "Stock" },
    ]);
  });
});
