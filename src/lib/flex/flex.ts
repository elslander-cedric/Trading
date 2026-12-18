import { XMLParser } from "fast-xml-parser";

/** Pure parsing of IBKR Flex Web Service replies and the year-to-date summary built from them. */

type Attrs = Record<string, string | undefined>;

export type FlexStatement = {
  fromDate: string;
  toDate: string;
  trades: Attrs[];
  cashTransactions: Attrs[];
};

/** One trading day of a report run with "Breakout by Day". */
export type FlexDay = {
  date: string; // ISO
  /** Only starting value, ending value and TWR are filled per day; the component fields stay 0. */
  changeInNav: Attrs | undefined;
  priorPeriodPositions: Attrs[];
  trades: Attrs[];
  cashTransactions: Attrs[];
  /** The Transaction Fees section (XML TransactionTax), when the query includes it. */
  transactionTaxes?: Attrs[];
  /** Base Currency per unit of each currency, on that day. */
  conversionRates: Record<string, number>;
  /** Commission Details: each trade's commission split into broker, exchange and regulatory parts. Undefined when the query lacks the section. */
  commissionDetails?: Attrs[];
  /** The Open Positions section at the day's end; undefined when the query does not include it. */
  openPositions?: Attrs[];
};

export type FlexReply =
  | { kind: "reference"; referenceCode: string }
  | { kind: "error"; code: number; message: string }
  /** `statement` is all days merged into one period. `accountId` is the Account the report is for. */
  | { kind: "report"; statement: FlexStatement; days: FlexDay[]; accountId: string | null };

export type RealizedBySymbol = {
  /** The underlying for options, so every leg of a spread lands in one row. */
  symbol: string;
  currency: string;
  realized: number;
  realizedBase: number;
  trades: number;
};

export type DividendsBySymbol = {
  symbol: string;
  grossBase: number;
  withholdingBase: number;
  netBase: number;
};

export type YearToDate = {
  from: string;
  to: string;
  realized: { totalBase: number; bySymbol: RealizedBySymbol[] };
  dividends: { grossBase: number; withholdingBase: number; netBase: number; bySymbol: DividendsBySymbol[] };
};

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "",
  parseAttributeValue: false,
  parseTagValue: false,
  isArray: (name) => ["FlexStatement", "Trade", "CashTransaction", "PriorPeriodPosition", "ConversionRate", "UnbundledCommissionDetail", "TransactionTax", "OpenPosition"].includes(name),
});

type RawStatement = {
  accountId?: string;
  fromDate: string;
  toDate: string;
  ChangeInNAV?: Attrs;
  PriorPeriodPositions?: { PriorPeriodPosition?: Attrs[] };
  Trades?: { Trade?: Attrs[] };
  CashTransactions?: { CashTransaction?: Attrs[] };
  TransactionTaxes?: { TransactionTax?: Attrs[] };
  ConversionRates?: { ConversionRate?: Attrs[] };
  /** An empty section arrives as "". */
  UnbundledCommissionDetails?: { UnbundledCommissionDetail?: Attrs[] } | "";
  /** An empty section parses as "" rather than an object. */
  OpenPositions?: { OpenPosition?: Attrs[] } | "";
};

/** Cash transactions can come both as a SUMMARY and a DETAIL row; keep one of each. */
const isDetail = (row: Attrs) => !row.levelOfDetail || row.levelOfDetail === "DETAIL";

function toDay(s: RawStatement): FlexDay {
  return {
    date: isoDate(s.fromDate),
    changeInNav: s.ChangeInNAV,
    priorPeriodPositions: s.PriorPeriodPositions?.PriorPeriodPosition ?? [],
    trades: s.Trades?.Trade ?? [],
    cashTransactions: (s.CashTransactions?.CashTransaction ?? []).filter(isDetail),
    ...(s.TransactionTaxes ? { transactionTaxes: (s.TransactionTaxes.TransactionTax ?? []).filter(isDetail) } : {}),
    conversionRates: Object.fromEntries(
      (s.ConversionRates?.ConversionRate ?? []).map((r) => [r.fromCurrency ?? "", Number(r.rate)]),
    ),
    ...(s.UnbundledCommissionDetails !== undefined && {
      commissionDetails: (s.UnbundledCommissionDetails || {}).UnbundledCommissionDetail ?? [],
    }),
    ...(s.OpenPositions === undefined
      ? {}
      : { openPositions: ((s.OpenPositions || {}).OpenPosition ?? []).filter((r) => !r.levelOfDetail || r.levelOfDetail === "SUMMARY") }),
  };
}

export function parseFlexReply(xml: string): FlexReply {
  const doc = parser.parse(xml);

  if (doc.FlexQueryResponse) {
    // With "Breakout by Day" on, IBKR sends one statement per trading day, in date order.
    const statements: RawStatement[] = doc.FlexQueryResponse.FlexStatements?.FlexStatement ?? [];
    if (statements.length === 0) throw new Error("Flex report contains no statement.");
    const days = statements.map(toDay);
    return {
      kind: "report",
      statement: {
        fromDate: statements[0].fromDate,
        toDate: statements[statements.length - 1].toDate,
        trades: days.flatMap((d) => d.trades),
        cashTransactions: days.flatMap((d) => d.cashTransactions),
      },
      days,
      accountId: statements[0].accountId || null,
    };
  }

  const response = doc.FlexStatementResponse;
  if (response?.Status === "Success" && response.ReferenceCode) {
    return { kind: "reference", referenceCode: String(response.ReferenceCode) };
  }
  if (response?.ErrorCode) {
    return { kind: "error", code: Number(response.ErrorCode), message: String(response.ErrorMessage ?? "") };
  }
  throw new Error("Unrecognised Flex Web Service reply.");
}

const num = (v: string | undefined) => (v === undefined || v === "" ? 0 : Number(v));
const isoDate = (d: string) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;

/** Options are reported as e.g. "MA  261218C00510000"; group them under "MA". */
function underlyingOf(t: Attrs): string {
  if (t.underlyingSymbol) return t.underlyingSymbol;
  const symbol = (t.symbol ?? "?").trim();
  return t.assetCategory === "OPT" ? symbol.split(/\s+/)[0] : symbol;
}

const DIVIDEND_TYPES = new Set(["Dividends", "Payment In Lieu Of Dividends"]);
const WITHHOLDING_TYPE = "Withholding Tax";

export function buildYearToDate(statement: FlexStatement): YearToDate {
  // Only executions: Order and Closed Lot rows repeat the same P&L.
  const executions = statement.trades.filter((t) => !t.levelOfDetail || t.levelOfDetail === "EXECUTION");

  const realized = new Map<string, RealizedBySymbol>();
  for (const t of executions) {
    const pnl = num(t.fifoPnlRealized);
    if (pnl === 0) continue;
    const symbol = underlyingOf(t);
    const row = realized.get(symbol) ?? { symbol, currency: t.currency ?? "", realized: 0, realizedBase: 0, trades: 0 };
    row.realized += pnl;
    row.realizedBase += pnl * num(t.fxRateToBase || "1");
    row.trades += 1;
    realized.set(symbol, row);
  }
  const realizedRows = [...realized.values()].sort((a, b) => Math.abs(b.realizedBase) - Math.abs(a.realizedBase));

  const dividends = new Map<string, DividendsBySymbol>();
  for (const c of statement.cashTransactions) {
    const isDividend = DIVIDEND_TYPES.has(c.type ?? "");
    const isWithholding = c.type === WITHHOLDING_TYPE;
    if (!isDividend && !isWithholding) continue;
    const symbol = c.symbol || "Other";
    const amountBase = num(c.amount) * num(c.fxRateToBase || "1");
    const row = dividends.get(symbol) ?? { symbol, grossBase: 0, withholdingBase: 0, netBase: 0 };
    if (isDividend) row.grossBase += amountBase;
    else row.withholdingBase += amountBase;
    row.netBase = row.grossBase + row.withholdingBase;
    dividends.set(symbol, row);
  }
  const dividendRows = [...dividends.values()].sort((a, b) => b.netBase - a.netBase);
  const sum = (rows: DividendsBySymbol[], key: "grossBase" | "withholdingBase" | "netBase") =>
    rows.reduce((total, r) => total + r[key], 0);

  return {
    from: isoDate(statement.fromDate),
    to: isoDate(statement.toDate),
    realized: {
      totalBase: realizedRows.reduce((total, r) => total + r.realizedBase, 0),
      bySymbol: realizedRows,
    },
    dividends: {
      grossBase: sum(dividendRows, "grossBase"),
      withholdingBase: sum(dividendRows, "withholdingBase"),
      netBase: sum(dividendRows, "netBase"),
      bySymbol: dividendRows,
    },
  };
}

const yyyymmdd = (d: Date) => d.toISOString().slice(0, 10).replaceAll("-", "");

/**
 * From 1 January to yesterday, the last day with a statement, as YYYYMMDD. An explicit range,
 * because IBKR generates the saved "Year to Date" period with daily breakout far more slowly.
 */
export function currentYearRange(now: Date): { from: string; to: string } {
  const yesterday = new Date(now.getTime() - 86_400_000);
  return { from: `${yesterday.getUTCFullYear()}0101`, to: yyyymmdd(yesterday) };
}
