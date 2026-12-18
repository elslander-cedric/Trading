import type { FlexDay } from "../flex/flex";
import { historyTypeOf, HISTORY_TYPES, type HistoryType } from "../history/type-pnl";

/**
 * Year Statement: one calendar year's dividends, withholding tax, interest, transaction taxes
 * and realized P&L, from the Flex history, in the Base Currency. Pure.
 *
 * It gathers what IBKR reports for the user's own tax return; it is not tax advice and works
 * nothing out for the return. Every figure names the Flex section and fields it comes from.
 *
 * A cash row counts in the year of its dateTime (when it was paid), not the day's statement it
 * came in: IBKR corrects a withholding months later with the original payment date. Trades count
 * in the year of their tradeDate.
 */

type Attrs = Record<string, string | undefined>;

export type CountryRow = {
  /** ISO country code, or null when Flex gives none. */
  country: string | null;
  dividends: number;
  paymentsInLieu: number;
  /** Negative: tax withheld. */
  withholding: number;
};

export type TaxRow = { description: string; amount: number };

export type RealizedLine = HistoryType | "Other";

export type YearStatement = {
  year: number;
  baseCurrency: string;
  /** The first and last day of the year in the history; null when it has none. */
  from: string | null;
  to: string | null;
  dividends: {
    /** Cash Transactions type Dividends. */
    gross: number;
    /** Cash Transactions type Payment In Lieu Of Dividends: paid instead of a dividend (CFDs, lent shares). */
    paymentsInLieu: number;
    /** Negative. Withholding on dividends and payments in lieu whose country is not BE. */
    foreignWithholding: number;
    /** Negative. Withholding whose country is BE (roerende voorheffing). */
    belgianWithholding: number;
    /** By country of the payer (issuerCountryCode), or of the tax when only that is known. */
    byCountry: CountryRow[];
    /** True when at least one row has no country: Flex's issuerCountryCode is missing. */
    countryMissing: boolean;
  };
  interest: {
    received: number;
    /** Negative. */
    paid: number;
    /** Negative. Withholding Tax rows on interest (no Instrument, or "interest" in the description). */
    withholding: number;
  };
  transactionTaxes: {
    /** Negative. The Trades section's taxes, which hold the TOB IBKR withholds. */
    onTrades: number;
    /** Negative. The Transaction Fees section by tax description, when the query includes it. */
    byDescription: TaxRow[] | null;
    /** Negative. Rows whose description names the Belgian tax; null without the Transaction Fees section. */
    tob: number | null;
  };
  /** Realized P&L by Instrument Type, after commissions, as IBKR's FIFO reports it. Information only. */
  realized: Record<RealizedLine, number> & { total: number };
};

export const SOURCES = {
  dividends: "Cash Transactions: type Dividends, amount × fxRateToBase, by dateTime",
  paymentsInLieu: "Cash Transactions: type Payment In Lieu Of Dividends, amount × fxRateToBase",
  country: "Cash Transactions: issuerCountryCode; for withholding, the country in the description (\"- US Tax\")",
  foreignWithholding: "Cash Transactions: types Withholding Tax and 871(m) Withholding on an Instrument, country not BE",
  belgianWithholding: "Cash Transactions: types Withholding Tax on an Instrument, country BE",
  interestReceived: "Cash Transactions: types Broker Interest Received and Bond Interest Received",
  interestPaid: "Cash Transactions: types Broker Interest Paid and Bond Interest Paid",
  interestWithholding: "Cash Transactions: type Withholding Tax without an Instrument, or on interest",
  taxesOnTrades: "Trades: taxes × fxRateToBase, executions only, by tradeDate",
  transactionFees: "Transaction Fees: taxAmount × fxRateToBase, by taxDescription and date",
  realized: "Trades: fifoPnlRealized × fxRateToBase, executions only, by assetCategory and subCategory",
} as const;

const num = (v: string | undefined) => (v === undefined || v === "" ? 0 : Number(v));

const DIVIDENDS = "Dividends";
const IN_LIEU = "Payment In Lieu Of Dividends";
const WITHHOLDING = new Set(["Withholding Tax", "871(m) Withholding"]);
const INTEREST_RECEIVED = new Set(["Broker Interest Received", "Bond Interest Received"]);
const INTEREST_PAID = new Set(["Broker Interest Paid", "Bond Interest Paid"]);
const BELGIUM = "BE";
const TOB = /belg|\bTOB\b|beurs|bourse|stock exchange tax/i;

/** YYYY-MM-DD from a Flex date such as "20230613", "20230613;101500" or "2023-06-13". */
function isoOf(flexDate: string | undefined): string | null {
  const digits = flexDate?.replace(/\D/g, "").slice(0, 8) ?? "";
  return digits.length === 8 ? `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}` : null;
}

/** The country a withholding is for: IBKR ends the description with e.g. "- US Tax". */
function withholdingCountry(row: Attrs): string | null {
  const fromDescription = row.description?.match(/\b([A-Z]{2}) Tax\b/)?.[1];
  if (fromDescription) return fromDescription;
  if (row.issuerCountryCode) return row.issuerCountryCode;
  return row.type === "871(m) Withholding" ? "US" : null;
}

/** IBKR withholds on credit interest too; those rows name no Instrument. */
const isOnInterest = (row: Attrs) => !row.symbol || /interest/i.test(row.description ?? "");

const isExecution = (t: Attrs) => !t.levelOfDetail || t.levelOfDetail === "EXECUTION";

/** The calendar years the history has data for, newest first. */
export function statementYears(days: FlexDay[]): number[] {
  return [...new Set(days.map((d) => Number(d.date.slice(0, 4))))].sort((a, b) => b - a);
}

export function yearStatement(days: FlexDay[], year: number): YearStatement {
  const prefix = String(year);
  const inYear = days.filter((d) => d.date.startsWith(prefix));
  const baseCurrency = inYear.find((d) => d.changeInNav?.currency)?.changeInNav?.currency ?? "EUR";

  /** The row in the Base Currency: its own rate, else the day's, else 1. */
  const toBase = (amount: number, row: Attrs, day: FlexDay) => {
    if (!row.currency || row.currency === baseCurrency) return amount;
    return amount * (num(row.fxRateToBase) || day.conversionRates[row.currency] || 1);
  };

  const countries = new Map<string | null, CountryRow>();
  const countryRow = (country: string | null) => {
    const row = countries.get(country) ?? { country, dividends: 0, paymentsInLieu: 0, withholding: 0 };
    countries.set(country, row);
    return row;
  };
  let foreignWithholding = 0;
  let belgianWithholding = 0;
  const interest = { received: 0, paid: 0, withholding: 0 };
  let onTrades = 0;
  const fees = new Map<string, number>();
  let sawFeesSection = false;
  const realized: Record<RealizedLine, number> = { ETF: 0, Stock: 0, Option: 0, CFD: 0, Other: 0 };

  // Rows are read from every day: a row paid in `year` can arrive in next year's first statements.
  for (const day of days) {
    for (const c of day.cashTransactions) {
      if (!(isoOf(c.dateTime) ?? day.date).startsWith(prefix)) continue;
      const amount = toBase(num(c.amount), c, day);
      const type = c.type ?? "";
      if (type === DIVIDENDS) countryRow(c.issuerCountryCode ?? null).dividends += amount;
      else if (type === IN_LIEU) countryRow(c.issuerCountryCode ?? null).paymentsInLieu += amount;
      else if (INTEREST_RECEIVED.has(type)) interest.received += amount;
      else if (INTEREST_PAID.has(type)) interest.paid += amount;
      else if (WITHHOLDING.has(type)) {
        if (isOnInterest(c)) {
          interest.withholding += amount;
          continue;
        }
        const country = withholdingCountry(c);
        countryRow(c.issuerCountryCode ?? country).withholding += amount;
        if (country === BELGIUM) belgianWithholding += amount;
        else foreignWithholding += amount;
      }
    }

    for (const t of day.trades) {
      if (!isExecution(t) || !(isoOf(t.tradeDate) ?? day.date).startsWith(prefix)) continue;
      onTrades += toBase(num(t.taxes), t, day);
      realized[historyTypeOf(t) ?? "Other"] += toBase(num(t.fifoPnlRealized), t, day);
    }

    if (day.transactionTaxes) {
      if (day.date.startsWith(prefix)) sawFeesSection = true;
      for (const f of day.transactionTaxes) {
        if (!(isoOf(f.date) ?? day.date).startsWith(prefix)) continue;
        const description = f.taxDescription || f.description || "Unnamed tax";
        fees.set(description, (fees.get(description) ?? 0) + toBase(num(f.taxAmount), f, day));
      }
    }
  }

  const byCountry = [...countries.values()].sort(
    (a, b) => b.dividends + b.paymentsInLieu - (a.dividends + a.paymentsInLieu) || (a.country ?? "~").localeCompare(b.country ?? "~"),
  );
  const byDescription = sawFeesSection
    ? [...fees].map(([description, amount]) => ({ description, amount })).sort((a, b) => a.amount - b.amount)
    : null;
  const lines: RealizedLine[] = [...HISTORY_TYPES, "Other"];

  return {
    year,
    baseCurrency,
    from: inYear[0]?.date ?? null,
    to: inYear.at(-1)?.date ?? null,
    dividends: {
      gross: sum(byCountry.map((r) => r.dividends)),
      paymentsInLieu: sum(byCountry.map((r) => r.paymentsInLieu)),
      foreignWithholding,
      belgianWithholding,
      byCountry,
      countryMissing: countries.has(null),
    },
    interest,
    transactionTaxes: {
      onTrades,
      byDescription,
      tob: byDescription && sum(byDescription.filter((r) => TOB.test(r.description)).map((r) => r.amount)),
    },
    realized: { ...realized, total: sum(lines.map((l) => realized[l])) },
  };
}

const sum = (values: number[]) => values.reduce((n, v) => n + v, 0);

/** RFC 4180: quote a field holding a comma, quote or line break. */
const csvField = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);
const amount = (v: number) => v.toFixed(2);

/** The Year Statement as CSV: one line per figure, with its source. Comma-separated, dot decimals. */
export function yearStatementCsv(s: YearStatement): string {
  const c = s.baseCurrency;
  const rows: string[][] = [
    ["section", "item", "country", `amount_${c.toLowerCase()}`, "source"],
    ["About", `Calendar year ${s.year}, Flex days ${s.from ?? "none"} to ${s.to ?? "none"}`, "", "", "IBKR Flex Web Service"],
    ["About", "Not tax advice: figures as IBKR reports them; check against your LYNX Activity Statement", "", "", ""],
    ["Dividends", "Dividends, gross", "", amount(s.dividends.gross), SOURCES.dividends],
    ["Dividends", "Payments in lieu of dividends, gross", "", amount(s.dividends.paymentsInLieu), SOURCES.paymentsInLieu],
    ["Dividends", "Foreign withholding tax", "", amount(s.dividends.foreignWithholding), SOURCES.foreignWithholding],
    ["Dividends", "Belgian withholding tax (roerende voorheffing)", "BE", amount(s.dividends.belgianWithholding), SOURCES.belgianWithholding],
    ...s.dividends.byCountry.flatMap((r) => {
      const country = r.country ?? "unknown";
      return [
        ["Dividends by country", "Dividends, gross", country, amount(r.dividends), SOURCES.country],
        ["Dividends by country", "Payments in lieu, gross", country, amount(r.paymentsInLieu), SOURCES.country],
        ["Dividends by country", "Withholding tax", country, amount(r.withholding), SOURCES.country],
      ];
    }),
    ["Interest", "Interest received", "", amount(s.interest.received), SOURCES.interestReceived],
    ["Interest", "Interest paid", "", amount(s.interest.paid), SOURCES.interestPaid],
    ["Interest", "Withholding tax on interest", "", amount(s.interest.withholding), SOURCES.interestWithholding],
    ["Transaction taxes", "Taxes on trades", "", amount(s.transactionTaxes.onTrades), SOURCES.taxesOnTrades],
    ...(s.transactionTaxes.byDescription ?? []).map((r) => ["Transaction taxes", r.description, "", amount(r.amount), SOURCES.transactionFees]),
    ...[...HISTORY_TYPES, "Other" as const].map((l) => [
      "Realized P&L (information only)",
      l,
      "",
      amount(s.realized[l]),
      SOURCES.realized,
    ]),
    ["Realized P&L (information only)", "Total", "", amount(s.realized.total), SOURCES.realized],
  ];
  return [...rows.map((r) => r.map(csvField).join(","))].join("\r\n") + "\r\n";
}
