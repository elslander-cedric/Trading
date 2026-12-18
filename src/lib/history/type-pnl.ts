import type { FlexDay } from "../flex/flex";

/**
 * Type P&L: what each Instrument Type earned per day, from Flex's daily statements. Pure.
 *
 * A type's day = MTM of positions held at the prior close (Prior Period Positions)
 * + MTM of that day's trades − their commissions + dividends net of withholding tax.
 * The Account's day = change in NAV − deposits and withdrawals. Other is the difference:
 * interest, fees and FX on cash.
 */

export const HISTORY_TYPES = ["ETF", "Stock", "Option", "CFD"] as const;
export type HistoryType = (typeof HISTORY_TYPES)[number];

type Attrs = Record<string, string | undefined>;

export type DayTypePnl = {
  date: string;
  byType: Record<HistoryType, number>;
  other: number;
  /** The Account's result for the day: change in NAV minus deposits and withdrawals. */
  total: number;
  deposits: number;
  nav: number;
};

export function historyTypeOf(row: Attrs): HistoryType | null {
  switch (row.assetCategory) {
    case "STK":
      return row.subCategory === "ETF" ? "ETF" : "Stock";
    case "OPT":
      return "Option";
    case "CFD":
      return "CFD";
    default:
      return null;
  }
}

const num = (v: string | undefined) => (v === undefined || v === "" ? 0 : Number(v));
/** "871(m) Withholding" is US tax on dividend payments on CFDs and other derivatives. */
const DIVIDEND_TYPES = new Set(["Dividends", "Payment In Lieu Of Dividends", "Withholding Tax", "871(m) Withholding"]);

/**
 * A trade's MTM to the day's close, in its own currency. IBKR's mtmPnl is 0 for CFDs,
 * so it is worked out from the prices; for other trades this equals mtmPnl.
 */
function tradeMtm(t: Attrs): number {
  if (!t.closePrice || !t.tradePrice) return num(t.mtmPnl);
  return (num(t.closePrice) - num(t.tradePrice)) * num(t.quantity) * (num(t.multiplier) || 1);
}

/** Base Currency per unit of `currency` on `day`; the row's own rate when the day lists none. */
export function rateToBase(day: FlexDay): (currency: string | undefined, row: Attrs) => number {
  const base = day.changeInNav?.currency ?? "EUR";
  return (currency, row) => {
    if (!currency || currency === base) return 1;
    return day.conversionRates[currency] ?? (currency === row.currency ? num(row.fxRateToBase) || 1 : 1);
  };
}

export function dayTypePnl(day: FlexDay): DayTypePnl {
  const rate = rateToBase(day);

  const byType: Record<HistoryType, number> = { ETF: 0, Stock: 0, Option: 0, CFD: 0 };
  const add = (row: Attrs, amountBase: number) => {
    const type = historyTypeOf(row);
    if (type) byType[type] += amountBase;
  };

  for (const p of day.priorPeriodPositions) add(p, num(p.priorMtmPnl) * rate(p.currency, p));
  for (const t of day.trades) {
    add(t, tradeMtm(t) * rate(t.currency, t) + num(t.ibCommission) * rate(t.ibCommissionCurrency, t));
  }

  let deposits = 0;
  for (const c of day.cashTransactions) {
    const amountBase = num(c.amount) * rate(c.currency, c);
    if (c.type === "Deposits/Withdrawals") deposits += amountBase;
    else if (DIVIDEND_TYPES.has(c.type ?? "")) add(c, amountBase);
  }

  const nav = num(day.changeInNav?.endingValue);
  const total = nav - num(day.changeInNav?.startingValue) - deposits;
  const typed = HISTORY_TYPES.reduce((n, t) => n + byType[t], 0);
  return { date: day.date, byType, other: total - typed, total, deposits, nav };
}

export type LineName = HistoryType | "Other";
export type CumulativeLine = { name: LineName; points: { date: string; value: number }[] };
export type CumulativeTypePnl = {
  /** Types with no activity in the period are left out; Other is always last. */
  lines: CumulativeLine[];
  totals: Record<LineName, number> & { total: number; deposits: number };
};

/** Cumulative Type P&L over [from, to], both ISO dates, inclusive. */
export function cumulativeTypePnl(days: DayTypePnl[], from: string, to: string): CumulativeTypePnl {
  const inPeriod = days.filter((d) => d.date >= from && d.date <= to);
  const names: LineName[] = [...HISTORY_TYPES, "Other"];
  const valueOf = (d: DayTypePnl, name: LineName) => (name === "Other" ? d.other : d.byType[name]);

  const lines = names
    .filter((name) => inPeriod.some((d) => Math.abs(valueOf(d, name)) > 0.005))
    .map((name) => {
      let sum = 0;
      return { name, points: inPeriod.map((d) => ({ date: d.date, value: (sum += valueOf(d, name)) })) };
    });

  const sumOf = (f: (d: DayTypePnl) => number) => inPeriod.reduce((n, d) => n + f(d), 0);
  const totals = Object.fromEntries(names.map((name) => [name, sumOf((d) => valueOf(d, name))])) as Record<LineName, number>;
  return { lines, totals: { ...totals, total: sumOf((d) => d.total), deposits: sumOf((d) => d.deposits) } };
}
