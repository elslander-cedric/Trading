import type { FlexDay } from "../flex/flex";
import { historyTypeOf } from "../history/type-pnl";
import { toCsv, type Cell, type CsvFormat } from "./csv";

/**
 * The Account's Executions and Cash Movements from the Flex history, as CSV. Pure.
 * Amounts are Flex's own, in the row's currency; the Base Currency columns use that day's
 * conversion rate, as the Trades tab does. See GLOSSARY.md: Execution, Cash Movement.
 */

type Attrs = Record<string, string | undefined>;

/** Both ISO dates, inclusive. */
export type DateRange = { from: string; to: string };

const num = (v: string | undefined) => (v === undefined || v === "" ? null : Number(v));
const isoDate = (d: string) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
const round2 = (v: number) => Math.round(v * 100) / 100;

function baseCurrencyOf(days: FlexDay[]): string {
  return days.find((d) => d.changeInNav?.currency)?.changeInNav?.currency ?? "EUR";
}

/** Base Currency per unit of `currency` on `day`; the row's own rate when the day lists none. */
function rateOf(day: FlexDay, currency: string | undefined, row: Attrs, base: string): number {
  if (!currency || currency === base) return 1;
  return day.conversionRates[currency] ?? (currency === row.currency ? (num(row.fxRateToBase) ?? 1) : 1);
}

const inRange = (day: FlexDay, range: DateRange) => day.date >= range.from && day.date <= range.to;

const SIDE: Record<string, string> = { BUY: "Buy", SELL: "Sell" };

export function executionsCsv(days: FlexDay[], range: DateRange, format: CsvFormat): string {
  const base = baseCurrencyOf(days);
  const header = [
    "Date",
    "Time",
    "Symbol",
    "Underlying",
    "Instrument Type",
    "Asset category",
    "Side",
    "Open/Close",
    "Quantity",
    "Price",
    "Multiplier",
    "Currency",
    "Commission",
    "Commission currency",
    "Realized P&L",
    `Realized P&L ${base}`,
    `Rate to ${base}`,
    "Notes",
    "Trade ID",
  ];
  const rows: Cell[][] = [];
  for (const day of days) {
    if (!inRange(day, range)) continue;
    // Only Executions: Order and Closed Lot rows repeat them.
    for (const t of day.trades) {
      if (t.levelOfDetail && t.levelOfDetail !== "EXECUTION") continue;
      const rate = rateOf(day, t.currency, t, base);
      const realized = num(t.fifoPnlRealized);
      const time = t.dateTime?.split(";")[1];
      rows.push([
        t.tradeDate ? isoDate(t.tradeDate) : day.date,
        time ? `${time.slice(0, 2)}:${time.slice(2, 4)}:${time.slice(4, 6)}` : null,
        (t.symbol ?? "").trim().replace(/\s+/g, " "),
        t.underlyingSymbol ?? null,
        historyTypeOf(t),
        t.assetCategory ?? null,
        SIDE[t.buySell ?? ""] ?? t.buySell ?? null,
        t.openCloseIndicator ?? null,
        num(t.quantity),
        num(t.tradePrice),
        num(t.multiplier),
        t.currency ?? null,
        num(t.ibCommission),
        t.ibCommissionCurrency ?? null,
        realized,
        realized === null ? null : round2(realized * rate),
        rate,
        t.notes ?? null,
        t.tradeID ?? null,
      ]);
    }
  }
  return toCsv(header, rows, format);
}

export const CASH_CATEGORIES = ["Deposit", "Withdrawal", "Dividend", "Withholding tax", "Interest", "Fee", "Other"] as const;
export type CashCategory = (typeof CASH_CATEGORIES)[number];

/** What a Flex Cash Transaction is, by its type and, for deposits and withdrawals, its sign. */
export function cashCategoryOf(row: Attrs): CashCategory {
  const type = row.type ?? "";
  if (type === "Deposits/Withdrawals") return (num(row.amount) ?? 0) < 0 ? "Withdrawal" : "Deposit";
  if (type === "Dividends" || type === "Payment In Lieu Of Dividends") return "Dividend";
  // "871(m) Withholding" is US tax on dividend payments on CFDs and other derivatives.
  if (type === "Withholding Tax" || type === "871(m) Withholding") return "Withholding tax";
  if (/interest/i.test(type)) return "Interest";
  if (/fee|commission adjustment/i.test(type)) return "Fee";
  return "Other";
}

export function cashMovementsCsv(days: FlexDay[], range: DateRange, format: CsvFormat): string {
  const base = baseCurrencyOf(days);
  const header = [
    "Date",
    "Category",
    "Flex type",
    "Symbol",
    "Instrument Type",
    "Description",
    "Currency",
    "Amount",
    `Amount ${base}`,
    `Rate to ${base}`,
  ];
  const rows: Cell[][] = [];
  for (const day of days) {
    if (!inRange(day, range)) continue;
    for (const c of day.cashTransactions) {
      const amount = num(c.amount);
      const rate = rateOf(day, c.currency, c, base);
      rows.push([
        day.date,
        cashCategoryOf(c),
        c.type ?? null,
        c.symbol?.trim() || null,
        historyTypeOf(c),
        c.description ?? null,
        c.currency ?? null,
        amount,
        amount === null ? null : round2(amount * rate),
        rate,
      ]);
    }
  }
  return toCsv(header, rows, format);
}
