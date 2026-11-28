import type { RawPaAllocation, RawPaPerformance } from "../ibkr/types";

/** Pure translation of IBKR PortfolioAnalyst data into performance and allocation views. */

export type PerformancePoint = {
  date: string; // ISO date
  accountValue: number; // Base Currency
  cumulativeReturn: number; // fraction since the period start
};

export type Performance = {
  /** "TWR" (time-weighted) or "MWR" (money-weighted), as IBKR computed it. */
  method: string;
  baseCurrency: string;
  totalReturn: number;
  points: PerformancePoint[];
  monthly: { month: string; return: number }[];
};

export type AllocationSlice = { name: string; weight: number };
export type Allocation = { dimension: string; slices: AllocationSlice[] }[];

const isoDate = (yyyymmdd: string) => `${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6, 8)}`;
const isoMonth = (yyyymm: string) => `${yyyymm.slice(0, 4)}-${yyyymm.slice(4, 6)}`;

export function buildPerformance(raw: RawPaPerformance): Performance | null {
  const returns = raw.cps.data[0];
  const navs = raw.nav.data[0];
  if (!returns || !navs || raw.cps.dates.length === 0) return null;

  const dates = raw.cps.dates;
  const lined =
    returns.returns.length === dates.length &&
    navs.navs.length === dates.length &&
    raw.nav.dates.every((d, i) => d === dates[i]);
  if (!lined) {
    throw new Error("PortfolioAnalyst return and account-value series do not line up by date.");
  }

  const monthly = raw.tpps.data[0];
  return {
    method: raw.pm,
    baseCurrency: returns.baseCurrency,
    totalReturn: returns.returns[returns.returns.length - 1],
    points: dates.map((d, i) => ({
      date: isoDate(d),
      accountValue: navs.navs[i],
      cumulativeReturn: returns.returns[i],
    })),
    monthly: monthly
      ? raw.tpps.dates.map((m, i) => ({ month: isoMonth(m), return: monthly.returns[i] }))
      : [],
  };
}

/**
 * Dimensions shown, in order. Country and Region are left out on purpose: IBKR
 * assigns funds to their domicile, so an Irish-domiciled world ETF holding mostly
 * US shares counts as "Ireland" and "Europe".
 */
const SHOWN_DIMENSIONS = [
  ["FINANCIAL_INSTRUMENT", "Instrument type"],
  ["SECTOR", "Sector"],
] as const;

export function buildAllocation(raw: RawPaAllocation): Allocation {
  return SHOWN_DIMENSIONS.flatMap(([key, dimension]) => {
    const items = raw.allocations[key]?.long?.items;
    if (!items) return [];
    const slices = items
      .filter((i) => i.weight > 0)
      .map((i) => ({ name: i.name, weight: i.weight }))
      .sort((a, b) => b.weight - a.weight);
    return [{ dimension, slices }];
  });
}
