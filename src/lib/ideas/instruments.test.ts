import { describe, expect, it } from "vitest";
import { isNameQuery, stockConids, toInstruments } from "./instruments";

describe("stockConids", () => {
  it("keeps share listings, drops duplicates and index-only hits", () => {
    const hits = [
      { conid: "265598", symbol: "AAPL", sections: [{ secType: "STK" }, { secType: "OPT" }] },
      { conid: 265598, symbol: "AAPL", sections: [{ secType: "STK" }] },
      { conid: 13455763, symbol: "SPX", sections: [{ secType: "IND" }] },
      { conid: 999, symbol: "X" },
      { conid: "not a number" },
    ];
    expect(stockConids(hits)).toEqual([265598, 999]);
  });
});

describe("toInstruments", () => {
  it("maps Stocks and ETFs in search order and leaves out the rest", () => {
    const secdef = [
      { conid: 2, ticker: "IWDA", name: "ISHARES CORE MSCI WORLD", currency: "EUR", listingExchange: "AEB", assetClass: "STK", type: "ETF" },
      { conid: 1, ticker: "ASML", name: "ASML HOLDING NV", currency: "EUR", listingExchange: "AEB", assetClass: "STK", type: "COMMON" },
      { conid: 3, ticker: "ES", currency: "USD", assetClass: "FUT" },
    ];
    expect(toInstruments([1, 2, 3, 4], secdef)).toEqual([
      { conid: 1, symbol: "ASML", name: "ASML HOLDING NV", exchange: "AEB", currency: "EUR", type: "Stock" },
      { conid: 2, symbol: "IWDA", name: "ISHARES CORE MSCI WORLD", exchange: "AEB", currency: "EUR", type: "ETF" },
    ]);
  });
});

describe("isNameQuery", () => {
  it("treats tickers as symbols and phrases or long words as company names", () => {
    expect(isNameQuery("ASML")).toBe(false);
    expect(isNameQuery("BRK B")).toBe(true);
    expect(isNameQuery("microsoft")).toBe(true);
  });
});
