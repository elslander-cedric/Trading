import { describe, expect, it } from "vitest";
import { buildYearToDate, currentYearRange, parseFlexReply } from "./flex";

const sendSuccess = `<FlexStatementResponse timestamp="28 November, 2026 11:00 AM EST">
<Status>Success</Status>
<ReferenceCode>1234567890</ReferenceCode>
<Url>https://ndcdyn.interactivebrokers.com/AccountManagement/FlexWebService/GetStatement</Url>
</FlexStatementResponse>`;

const inProgress = `<FlexStatementResponse timestamp="28 November, 2026 11:00 AM EST">
<Status>Warn</Status>
<ErrorCode>1019</ErrorCode>
<ErrorMessage>Statement generation in progress. Please try again shortly.</ErrorMessage>
</FlexStatementResponse>`;

const report = `<FlexQueryResponse queryName="trading-app-ytd" type="AF">
<FlexStatements count="1">
<FlexStatement accountId="U1" fromDate="20260101" toDate="20261127" period="YearToDate" whenGenerated="20261128;050000">
<Trades>
<Trade levelOfDetail="EXECUTION" symbol="ASML" currency="EUR" fxRateToBase="1" assetCategory="STK" buySell="SELL" quantity="-2" tradeDate="20260310" fifoPnlRealized="150.5" />
<Trade levelOfDetail="EXECUTION" symbol="NVDA" currency="USD" fxRateToBase="0.9" assetCategory="STK" buySell="SELL" quantity="-1" tradeDate="20260412" fifoPnlRealized="-100" />
<Trade levelOfDetail="EXECUTION" symbol="ASML" currency="EUR" fxRateToBase="1" assetCategory="STK" buySell="SELL" quantity="-1" tradeDate="20260601" fifoPnlRealized="49.5" />
<Trade levelOfDetail="EXECUTION" symbol="IWDA" currency="EUR" fxRateToBase="1" assetCategory="STK" buySell="BUY" quantity="5" tradeDate="20260701" fifoPnlRealized="0" />
<Trade levelOfDetail="ORDER" symbol="ASML" currency="EUR" fxRateToBase="1" assetCategory="STK" buySell="SELL" quantity="-3" tradeDate="20260310" fifoPnlRealized="200" />
</Trades>
<CashTransactions>
<CashTransaction type="Dividends" symbol="LLY" currency="USD" fxRateToBase="0.9" amount="10" dateTime="20260610" />
<CashTransaction type="Withholding Tax" symbol="LLY" currency="USD" fxRateToBase="0.9" amount="-1.5" dateTime="20260610" />
<CashTransaction type="Payment In Lieu Of Dividends" symbol="IUSA" currency="EUR" fxRateToBase="1" amount="4" dateTime="20260815" />
<CashTransaction type="Deposits/Withdrawals" currency="EUR" fxRateToBase="1" amount="1000" dateTime="20260901" />
</CashTransactions>
</FlexStatement>
</FlexStatements>
</FlexQueryResponse>`;

describe("parseFlexReply", () => {
  it("reads a reference code from a successful SendRequest", () => {
    expect(parseFlexReply(sendSuccess)).toEqual({ kind: "reference", referenceCode: "1234567890" });
  });

  it("reads IBKR's error code and message", () => {
    expect(parseFlexReply(inProgress)).toEqual({
      kind: "error",
      code: 1019,
      message: "Statement generation in progress. Please try again shortly.",
    });
  });

  it("recognises a finished report", () => {
    expect(parseFlexReply(report).kind).toBe("report");
  });

  it("reads the Account the report is for", () => {
    const r = parseFlexReply(report);
    expect(r.kind === "report" && r.accountId).toBe("U1");
  });

  it("rejects anything else", () => {
    expect(() => parseFlexReply("<html>nope</html>")).toThrow(/Flex/);
  });
});

describe("buildYearToDate", () => {
  const reply = parseFlexReply(report);
  if (reply.kind !== "report") throw new Error("fixture should parse as a report");
  const ytd = buildYearToDate(reply.statement);

  it("reports the statement period", () => {
    expect(ytd.from).toBe("2026-01-01");
    expect(ytd.to).toBe("2026-11-27");
  });

  it("sums realized P&L per symbol in the Base Currency, from executions only", () => {
    expect(ytd.realized.bySymbol).toEqual([
      { symbol: "ASML", currency: "EUR", realized: 200, realizedBase: 200, trades: 2 },
      { symbol: "NVDA", currency: "USD", realized: -100, realizedBase: -90, trades: 1 },
    ]);
    expect(ytd.realized.totalBase).toBe(110);
  });

  it("groups option legs under their underlying, so a spread shows its net result", () => {
    const spread = report.replace(
      "</Trades>",
      `<Trade levelOfDetail="EXECUTION" symbol="MA    261218C00510000" underlyingSymbol="MA" currency="USD" fxRateToBase="1" assetCategory="OPT" fifoPnlRealized="1000" />
<Trade levelOfDetail="EXECUTION" symbol="MA 261218C00520000" currency="USD" fxRateToBase="1" assetCategory="OPT" fifoPnlRealized="-900" />
</Trades>`,
    );
    const r = parseFlexReply(spread);
    if (r.kind !== "report") throw new Error("expected a report");
    const ma = buildYearToDate(r.statement).realized.bySymbol.find((s) => s.symbol === "MA");
    expect(ma).toEqual({ symbol: "MA", currency: "USD", realized: 100, realizedBase: 100, trades: 2 });
  });

  it("splits dividends into gross, withholding tax and net, in the Base Currency", () => {
    expect(ytd.dividends.grossBase).toBeCloseTo(13, 6); // 10 × 0.9 + 4
    expect(ytd.dividends.withholdingBase).toBeCloseTo(-1.35, 6);
    expect(ytd.dividends.netBase).toBeCloseTo(11.65, 6);
  });

  it("lists dividends per symbol, largest net first, ignoring deposits", () => {
    expect(ytd.dividends.bySymbol.map((d) => d.symbol)).toEqual(["LLY", "IUSA"]);
    expect(ytd.dividends.bySymbol[0]).toEqual({ symbol: "LLY", grossBase: 9, withholdingBase: -1.35, netBase: 7.65 });
  });

  it("handles a statement with a single trade and no cash transactions", () => {
    const one = report
      .replace(/<CashTransactions>[\s\S]*<\/CashTransactions>/, "")
      .replace(/(<Trade [^>]*NVDA[^>]*\/>)[\s\S]*<\/Trades>/, "$1</Trades>")
      .replace(/<Trade [^>]*ASML[^>]*\/>\n/, "");
    const r = parseFlexReply(one);
    if (r.kind !== "report") throw new Error("expected a report");
    const y = buildYearToDate(r.statement);
    expect(y.realized.bySymbol.map((s) => s.symbol)).toEqual(["NVDA"]);
    expect(y.dividends.netBase).toBe(0);
  });
});

describe("a report broken out by day", () => {
  const daily = `<FlexQueryResponse queryName="trading-app-ytd" type="AF">
<FlexStatements count="3">
<FlexStatement accountId="U1" fromDate="20260102" toDate="20260102" period="" whenGenerated="20261128;050000">
<Trades>
<Trade levelOfDetail="EXECUTION" symbol="ASML" currency="EUR" fxRateToBase="1" assetCategory="STK" fifoPnlRealized="100" />
</Trades>
<CashTransactions />
</FlexStatement>
<FlexStatement accountId="U1" fromDate="20260105" toDate="20260105" period="" whenGenerated="20261128;050000">
<Trades />
<CashTransactions>
<CashTransaction type="Dividends" symbol="LLY" currency="USD" fxRateToBase="0.9" amount="10" />
</CashTransactions>
</FlexStatement>
<FlexStatement accountId="U1" fromDate="20261127" toDate="20261127" period="" whenGenerated="20261128;050000">
<Trades>
<Trade levelOfDetail="EXECUTION" symbol="ASML" currency="EUR" fxRateToBase="1" assetCategory="STK" fifoPnlRealized="50" />
</Trades>
</FlexStatement>
</FlexStatements>
</FlexQueryResponse>`;

  it("reads every daily statement, spanning the first to the last day", () => {
    const r = parseFlexReply(daily);
    if (r.kind !== "report") throw new Error("expected a report");
    const y = buildYearToDate(r.statement);
    expect(y.from).toBe("2026-01-02");
    expect(y.to).toBe("2026-11-27");
    expect(y.realized.totalBase).toBe(150);
    expect(y.dividends.grossBase).toBe(9);
  });
});

describe("cash transactions reported at two levels of detail", () => {
  const both = `<FlexQueryResponse queryName="trading-app-ytd" type="AF">
<FlexStatements count="1">
<FlexStatement accountId="U1" fromDate="20260331" toDate="20260331" period="" whenGenerated="20261128;050000">
<CashTransactions>
<CashTransaction type="Dividends" symbol="IUSA" currency="EUR" fxRateToBase="1" amount="1.68" levelOfDetail="SUMMARY" />
<CashTransaction type="Dividends" symbol="IUSA" currency="EUR" fxRateToBase="1" amount="1.68" levelOfDetail="DETAIL" />
</CashTransactions>
</FlexStatement>
</FlexStatements>
</FlexQueryResponse>`;

  it("counts each dividend once, from the DETAIL rows", () => {
    const r = parseFlexReply(both);
    if (r.kind !== "report") throw new Error("expected a report");
    expect(buildYearToDate(r.statement).dividends.grossBase).toBeCloseTo(1.68, 6);
    expect(r.days[0].cashTransactions).toHaveLength(1);
  });
});

describe("the days of a report", () => {
  const day = `<FlexQueryResponse queryName="trading-app-ytd" type="AF">
<FlexStatements count="1">
<FlexStatement accountId="U1" fromDate="20251118" toDate="20251118" period="" whenGenerated="20261128;050000">
<ChangeInNAV currency="EUR" fromDate="20251118" toDate="20251118" startingValue="397.5" endingValue="391.2" twr="-1.58" />
<PriorPeriodPositions>
<PriorPeriodPosition currency="USD" fxRateToBase="0.86351" assetCategory="STK" subCategory="ETF" symbol="RENW" date="20251118" price="13.156" priorMtmPnl="-7.74" />
</PriorPeriodPositions>
<ConversionRates>
<ConversionRate reportDate="20251118" fromCurrency="USD" toCurrency="EUR" rate="0.86351" />
</ConversionRates>
</FlexStatement>
</FlexStatements>
</FlexQueryResponse>`;

  it("keeps each day's NAV change, Prior Period Positions and conversion rates", () => {
    const r = parseFlexReply(day);
    if (r.kind !== "report") throw new Error("expected a report");
    const d = r.days[0];
    expect(d.date).toBe("2025-11-18");
    expect(d.changeInNav?.endingValue).toBe("391.2");
    expect(d.priorPeriodPositions).toHaveLength(1);
    expect(d.conversionRates).toEqual({ USD: 0.86351 });
    expect(d.commissionDetails).toBeUndefined();
    expect(d.openPositions).toBeUndefined();
  });

  const withDetails = (section: string) => `<FlexQueryResponse queryName="trading-app-ytd" type="AF">
<FlexStatements count="1">
<FlexStatement accountId="U1" fromDate="20251118" toDate="20251118" period="" whenGenerated="20261128;050000">
${section}
</FlexStatement>
</FlexStatements>
</FlexQueryResponse>`;

  it("reads Commission Details, and tells an empty section from a missing one", () => {
    const full = parseFlexReply(
      withDetails(`<UnbundledCommissionDetails>
<UnbundledCommissionDetail tradeID="7" exchange="ARCA" totalCommission="-1" brokerExecutionCharge="-0.8" thirdPartyRegulatoryCharge="-0.2" />
</UnbundledCommissionDetails>`),
    );
    const empty = parseFlexReply(withDetails("<UnbundledCommissionDetails />"));
    if (full.kind !== "report" || empty.kind !== "report") throw new Error("expected reports");
    expect(full.days[0].commissionDetails).toEqual([
      { tradeID: "7", exchange: "ARCA", totalCommission: "-1", brokerExecutionCharge: "-0.8", thirdPartyRegulatoryCharge: "-0.2" },
    ]);
    expect(empty.days[0].commissionDetails).toEqual([]);
  });
});

describe("the Transaction Fees section", () => {
  const xml = (section: string) => `<FlexQueryResponse><FlexStatements count="1">
<FlexStatement accountId="U1" fromDate="20260105" toDate="20260105">${section}</FlexStatement>
</FlexStatements></FlexQueryResponse>`;

  it("reads its rows, one level of detail only", () => {
    const r = parseFlexReply(
      xml(`<TransactionTaxes>
<TransactionTax levelOfDetail="SUMMARY" taxDescription="Belgian Transaction Tax" taxAmount="-3" currency="EUR" />
<TransactionTax levelOfDetail="DETAIL" taxDescription="Belgian Transaction Tax" taxAmount="-3" currency="EUR" date="20260105" />
</TransactionTaxes>`),
    );
    if (r.kind !== "report") throw new Error("expected a report");
    expect(r.days[0].transactionTaxes).toEqual([
      { levelOfDetail: "DETAIL", taxDescription: "Belgian Transaction Tax", taxAmount: "-3", currency: "EUR", date: "20260105" },
    ]);
  });

  it("is left out when the query does not include it", () => {
    const r = parseFlexReply(xml(""));
    if (r.kind !== "report") throw new Error("expected a report");
    expect(r.days[0].transactionTaxes).toBeUndefined();
  });
});

describe("currentYearRange", () => {
  it("runs from 1 January to yesterday", () => {
    expect(currentYearRange(new Date("2026-11-28T10:00:00Z"))).toEqual({ from: "20260101", to: "20261127" });
  });

  it("covers last year on 1 January, when this year has no statement yet", () => {
    expect(currentYearRange(new Date("2027-01-01T10:00:00Z"))).toEqual({ from: "20260101", to: "20261231" });
  });
});

describe("the Open Positions section", () => {
  const withOpen = (section: string) => `<FlexQueryResponse queryName="trading-app-ytd" type="AF">
<FlexStatements count="1">
<FlexStatement accountId="U1" fromDate="20261217" toDate="20261217" period="" whenGenerated="20261218;050000">
${section}
</FlexStatement>
</FlexStatements>
</FlexQueryResponse>`;

  it("reads Open Positions at summary level, and tells an empty section from a missing one", () => {
    const r = parseFlexReply(
      withOpen(`<OpenPositions>
<OpenPosition levelOfDetail="SUMMARY" conid="1" symbol="IUSA" currency="EUR" assetCategory="STK" position="10" markPrice="50" positionValue="500" />
<OpenPosition levelOfDetail="LOT" conid="1" symbol="IUSA" currency="EUR" assetCategory="STK" position="4" />
</OpenPositions>`),
    );
    if (r.kind !== "report") throw new Error("expected a report");
    expect(r.days[0].openPositions).toEqual([expect.objectContaining({ symbol: "IUSA", position: "10", positionValue: "500" })]);
    const empty = parseFlexReply(withOpen("<OpenPositions />"));
    if (empty.kind !== "report") throw new Error("expected a report");
    expect(empty.days[0].openPositions).toEqual([]);
  });
});
