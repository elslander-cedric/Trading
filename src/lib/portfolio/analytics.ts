import type { BackendPortfolio } from "../backend/portfolio";

/**
 * Performance and Allocation without PortfolioAnalyst (ADR 0005). Pure.
 *
 * Returns come from the Flex history: each day's Net Liquidation Value at the start and
 * end, and the deposits and withdrawals that day. Like IBKR, a deposit counts from the
 * start of its day, so the day's return is (end − start − deposits) / (start + deposits).
 * This matches the `twr` Flex reports per day, and PortfolioAnalyst's daily returns.
 */

/** One day of the Account, in the Base Currency. `deposits` is negative for withdrawals. */
export type NavDay = { date: string; start: number; end: number; deposits: number };

export type PerformancePoint = {
  date: string; // ISO date
  accountValue: number; // Base Currency
  /** Time-weighted Return since the period start, as a fraction. */
  cumulativeReturn: number;
};

export type Performance = {
  baseCurrency: string;
  from: string;
  to: string;
  /** Time-weighted Return over the period, as a fraction. */
  timeWeighted: number;
  /** Money-weighted Return over the period (not annualised); null when it can't be solved. */
  moneyWeighted: number | null;
  points: PerformancePoint[];
  monthly: { month: string; return: number }[];
};

/** The day's return with deposits taken out. 0 when there was nothing invested. */
export function dailyReturn(day: NavDay): number {
  const invested = day.start + day.deposits;
  if (invested <= 0) return 0;
  return (day.end - invested) / invested;
}

/** Cumulative Time-weighted Return after each day, the first day's own return included. */
export function timeWeighted(days: NavDay[]): PerformancePoint[] {
  let growth = 1;
  return days.map((d) => {
    growth *= 1 + dailyReturn(d);
    return { date: d.date, accountValue: d.end, cumulativeReturn: growth - 1 };
  });
}

/** Each calendar month's Time-weighted Return, from cumulative points in date order. */
export function monthlyReturns(points: PerformancePoint[]): { month: string; return: number }[] {
  const months: { month: string; return: number }[] = [];
  let before = 1; // growth at the end of the previous month
  points.forEach((p, i) => {
    const month = p.date.slice(0, 7);
    const last = i === points.length - 1 || points[i + 1].date.slice(0, 7) !== month;
    if (!last) return;
    const growth = 1 + p.cumulativeReturn;
    months.push({ month, return: growth / before - 1 });
    before = growth;
  });
  return months;
}

const DAY_MS = 86_400_000;
const dayNumber = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / DAY_MS;

/**
 * The Money-weighted Return over the days: the internal rate of return of the opening value,
 * the deposits and withdrawals (each at the start of its day) and the closing value, in
 * calendar days, expressed over the whole period rather than per year. Null when there is
 * nothing to measure or no rate fits.
 */
export function moneyWeighted(days: NavDay[]): number | null {
  if (days.length === 0) return null;
  const first = dayNumber(days[0].date);
  const length = dayNumber(days[days.length - 1].date) + 1 - first;
  // Money in, at the time it came in, counted in days before the period's end.
  const flows = [{ amount: days[0].start, before: length }];
  for (const d of days) if (d.deposits !== 0) flows.push({ amount: d.deposits, before: length - (dayNumber(d.date) - first) });
  const end = days[days.length - 1].end;
  if (!flows.some((f) => f.amount > 0)) return null;

  // What the money in would be worth at the end, growing at `rate` a day, minus what it is worth.
  const surplus = (rate: number) => flows.reduce((n, f) => n + f.amount * Math.pow(1 + rate, f.before), 0) - end;
  // Bisection on the daily rate: robust, and a period of years needs only a few dozen steps.
  let low = -0.5;
  let high = 0.5;
  if (surplus(low) > 0 || surplus(high) < 0) return null;
  for (let i = 0; i < 200 && high - low > 1e-15; i++) {
    const mid = (low + high) / 2;
    if (surplus(mid) > 0) high = mid;
    else low = mid;
  }
  return Math.pow(1 + (low + high) / 2, length) - 1;
}

/** The period's Performance; null when no day falls in [from, to] (ISO dates, inclusive). */
export function buildPerformance(days: NavDay[], from: string, to: string, baseCurrency: string): Performance | null {
  const inPeriod = days.filter((d) => d.date >= from && d.date <= to);
  if (inPeriod.length === 0) return null;
  const points = timeWeighted(inPeriod);
  return {
    baseCurrency,
    from: inPeriod[0].date,
    to: inPeriod[inPeriod.length - 1].date,
    timeWeighted: points[points.length - 1].cumulativeReturn,
    moneyWeighted: moneyWeighted(inPeriod),
    points,
    monthly: monthlyReturns(points),
  };
}

/**
 * Today, from the live Net Liquidation Value, after the last day in the history. Deposits
 * made today are not known until the next Flex report, so they would count as return for
 * one day; the next report replaces this day.
 */
export function liveDay(history: NavDay[], today: string, netLiquidation: number): NavDay | null {
  const last = history[history.length - 1];
  if (!last || last.date >= today) return null;
  return { date: today, start: last.end, end: netLiquidation, deposits: 0 };
}

/**
 * Whether IB Gateway's live value may be put after the Flex history: only when both are the
 * same Account. The Flex history is always the live Account's; a Paper Account's value is
 * never added to it.
 */
export function sameAccount(flexAccountId: string | null, gatewayAccountId: string): "same" | "other" | "unknown" {
  if (!flexAccountId) return "unknown";
  return flexAccountId === gatewayAccountId ? "same" : "other";
}

/** The same date one year earlier: the start of "the last 12 months". */
export function yearBefore(iso: string): string {
  return `${Number(iso.slice(0, 4)) - 1}${iso.slice(4)}`;
}

// --- Allocation ---

export type AllocationSlice = { name: string; weight: number };
export type Allocation = { dimension: string; slices: AllocationSlice[] }[];

/** One Position's share of the Account, in the Base Currency. */
export type Holding = { type: string; sector: string; currency: string; value: number };

/** IBKR's classification of one contract, from its contract details. */
export type Classification = { industry: string | null; category: string | null; underConId: number | null };

export const UNCLASSIFIED = "Not classified by IBKR";
/** IBKR gives ETFs no industry, and the TWS API does not show what a fund holds. */
export const FUNDS = "ETFs (not split by sector)";

/** A contract's industry, or its Underlying's for Options and CFDs, which IBKR leaves unclassified. */
export function sectorOf(conid: number, type: string, classes: Map<number, Classification>): string {
  const own = classes.get(conid);
  const industry = own?.industry ?? (own?.underConId ? classes.get(own.underConId)?.industry : null);
  if (industry) return industry;
  return type === "ETF" ? FUNDS : UNCLASSIFIED;
}

/** A Position's Instrument Type: ETF, Stock, Option or CFD; anything else by its IBKR type. */
export function instrumentTypeOf(secType: string, stockType: string | null): string {
  switch (secType) {
    case "STK":
      return stockType === "ETF" ? "ETF" : "Stock";
    case "OPT":
      return "Option";
    case "CFD":
      return "CFD";
    default:
      return secType;
  }
}

/** The backend's Positions as Holdings. Sectors are IBKR's industries by contract id (see sectorOf). */
export function holdingsOf(raw: BackendPortfolio, classes: Map<number, Classification>): Holding[] {
  return raw.positions.map((p) => {
    const rate = raw.exchangeRates[p.currency];
    if (rate === undefined) throw new Error(`IBKR sent no exchange rate for ${p.currency}; cannot value ${p.symbol}.`);
    const type = instrumentTypeOf(p.secType, p.stockType);
    return {
      type,
      sector: sectorOf(p.conid, type, classes),
      currency: p.currency,
      value: p.marketValue * rate,
    };
  });
}

/**
 * The Net Liquidation Value split by Instrument Type, sector and currency. Cash is its own
 * slice in each, and counts in its currency, so each dimension adds up to the whole Account.
 * Sold Options are negative slices. Region and country are not shown: the TWS API gives no
 * company country, and IBKR places funds where they are domiciled, not what they hold.
 */
export function buildAllocation(
  holdings: Holding[],
  cash: { currency: string; baseValue: number }[],
  netLiquidation: number,
): Allocation {
  if (netLiquidation <= 0) return [];
  const split = (dimension: string, keyOf: (h: Holding) => string, cashKey: (c: { currency: string }) => string) => {
    const sums = new Map<string, number>();
    const add = (name: string, value: number) => sums.set(name, (sums.get(name) ?? 0) + value);
    for (const h of holdings) add(keyOf(h), h.value);
    for (const c of cash) add(cashKey(c), c.baseValue);
    const slices = [...sums.entries()]
      .map(([name, value]) => ({ name, weight: value / netLiquidation }))
      .filter((s) => Math.abs(s.weight) >= 0.00005)
      .sort((a, b) => b.weight - a.weight || a.name.localeCompare(b.name));
    return { dimension, slices };
  };
  return [
    split("Instrument type", (h) => h.type, () => "Cash"),
    split("Sector", (h) => h.sector, () => "Cash"),
    split("Currency", (h) => h.currency, (c) => c.currency),
  ];
}
