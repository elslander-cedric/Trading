import type { FlexDay } from "../flex/flex";
import { historyTypeOf, rateToBase } from "../history/type-pnl";

/**
 * Costs & charges: what the Account paid IBKR and the markets, per day, from Flex's
 * daily statements. Pure. Amounts are in the Base Currency, and a cost is positive;
 * a refund (a negative fee or a commission adjustment in the Account's favour) lowers it.
 */

export const COST_KINDS = ["commissions", "exchangeFees", "transactionTaxes", "fxConversion", "otherFees", "interestPaid"] as const;
export type CostKind = (typeof COST_KINDS)[number];

export const COST_LABEL: Record<CostKind, string> = {
  commissions: "Commissions",
  exchangeFees: "Exchange & regulatory fees",
  transactionTaxes: "Transaction taxes (TOB)",
  fxConversion: "Currency conversion",
  otherFees: "Market data & other fees",
  interestPaid: "Interest paid",
};

/** The Instrument Type a commission belongs to; "Other" for anything outside the four, such as bonds or futures. */
export type CostGroup = "ETF" | "Stock" | "Option" | "CFD" | "Other";

export type CostItem = {
  kind: CostKind;
  /** Instrument Type of the trade, for commissions, exchange fees and transaction taxes. */
  group: CostGroup | null;
  /** The currency the cost was charged in. */
  currency: string;
  amount: number;
};

export type DayCosts = {
  date: string;
  /** Net Liquidation Value at the day's close. */
  nav: number;
  /** Value of the day's trades, currency conversions left out. */
  tradedValue: number;
  items: CostItem[];
  /** Whether the day's Trades rows carry the `taxes` field, i.e. the report could show a transaction tax. */
  taxesReported: boolean;
  /** Whether the report has Commission Details, so exchange and regulatory fees are split from commissions. */
  feesUnbundled: boolean;
};

type Attrs = Record<string, string | undefined>;

const num = (v: string | undefined) => (v === undefined || v === "" ? 0 : Number(v));

/** Cash Transaction types that are costs, and what they count as. */
const CASH_KINDS: Record<string, CostKind> = {
  "Broker Interest Paid": "interestPaid",
  "Other Fees": "otherFees",
  "Commission Adjustments": "commissions",
};

/** Commission Details fields that are not the broker's own commission. */
const THIRD_PARTY_FIELDS = [
  "thirdPartyExecutionCharge",
  "thirdPartyClearingCharge",
  "thirdPartyRegulatoryCharge",
  "regFINRATradingActivityFee",
  "regSection31TransactionFee",
  "regOther",
];
const BROKER_FIELDS = ["brokerExecutionCharge", "brokerClearingCharge", "other"];

const isExecution = (t: Attrs) => !t.levelOfDetail || t.levelOfDetail === "EXECUTION";

/**
 * The share of a trade's commission that went to exchanges and regulators, from its
 * Commission Details row. Taken as a share, so the parts always add up to ibCommission,
 * whichever sign IBKR gives the detail fields.
 */
function thirdPartyShare(detail: Attrs | undefined): number {
  if (!detail) return 0;
  const sum = (fields: string[]) => fields.reduce((n, f) => n + Math.abs(num(detail[f])), 0);
  const third = sum(THIRD_PARTY_FIELDS);
  const all = third + sum(BROKER_FIELDS);
  return all > 0 ? third / all : 0;
}

/** A trade's value in its own currency: quantity × price × multiplier (a CFD's full exposure, an Option's premium). */
const tradeValue = (t: Attrs) => Math.abs(num(t.quantity) * num(t.tradePrice) * (num(t.multiplier) || 1));

export function dayCosts(day: FlexDay): DayCosts {
  const rate = rateToBase(day);
  const items: CostItem[] = [];
  const push = (kind: CostKind, group: CostGroup | null, currency: string, amount: number) => {
    if (Math.abs(amount) > 1e-9) items.push({ kind, group, currency, amount });
  };

  const details = new Map((day.commissionDetails ?? []).map((d) => [d.tradeID ?? "", d]));
  let tradedValue = 0;
  let taxesReported = false;
  for (const t of day.trades.filter(isExecution)) {
    const currency = t.ibCommissionCurrency ?? t.currency ?? "";
    const commission = -num(t.ibCommission) * rate(t.ibCommissionCurrency, t);
    if (t.assetCategory === "CASH") {
      // A currency conversion: its commission is the cost of converting, and it is not trading.
      push("fxConversion", null, currency, commission);
      continue;
    }
    const group: CostGroup = historyTypeOf(t) ?? "Other";
    const share = thirdPartyShare(details.get(t.tradeID ?? ""));
    push("commissions", group, currency, commission * (1 - share));
    push("exchangeFees", group, currency, commission * share);
    if (t.taxes !== undefined) taxesReported = true;
    push("transactionTaxes", group, t.currency ?? "", -num(t.taxes) * rate(t.currency, t));
    tradedValue += tradeValue(t) * rate(t.currency, t);
  }

  for (const c of day.cashTransactions) {
    const kind = CASH_KINDS[c.type ?? ""];
    if (kind) push(kind, kind === "commissions" ? (historyTypeOf(c) ?? "Other") : null, c.currency ?? "", -num(c.amount) * rate(c.currency, c));
  }

  return {
    date: day.date,
    nav: num(day.changeInNav?.endingValue),
    tradedValue,
    items,
    taxesReported,
    feesUnbundled: day.commissionDetails !== undefined,
  };
}

export type CostBucket = { label: string; byKind: Record<CostKind, number>; total: number; tradedValue: number };
export type CostSummary = {
  byKind: Record<CostKind, number>;
  total: number;
  tradedValue: number;
  /** Average of the daily Net Liquidation Values in the period. */
  averageNav: number;
  /** Total costs as a fraction of traded value; null when nothing was traded. */
  ofTradedValue: number | null;
  /** Total costs as a fraction of the average Net Liquidation Value; null without a value. */
  ofAverageNav: number | null;
  /** Commissions and exchange fees per Instrument Type, largest first. */
  commissionsByGroup: { name: CostGroup; amount: number }[];
  /** Commissions and exchange fees per currency charged in, largest first. */
  commissionsByCurrency: { name: string; amount: number }[];
  /** One row per month, or per year when the period spans more than one calendar year. */
  buckets: CostBucket[];
  bucketUnit: "month" | "year";
  /**
   * Cumulative costs day by day: all costs, then each Chart Group with a cost in the period.
   * Just all costs when only one group has any; empty when nothing was paid.
   */
  lines: { name: string; points: { date: string; value: number }[] }[];
  /** Days in the period, and whether each had taxes or Commission Details in its report. */
  coverage: { days: number; taxesReported: boolean; feesUnbundled: boolean };
};

/** The chart's lines: the kinds folded into four, so the chart keeps to five lines with the total. */
const CHART_GROUPS: { name: string; kinds: CostKind[] }[] = [
  { name: "Trading costs", kinds: ["commissions", "exchangeFees", "transactionTaxes"] },
  { name: "Currency conversion", kinds: ["fxConversion"] },
  { name: "Fees", kinds: ["otherFees"] },
  { name: "Interest paid", kinds: ["interestPaid"] },
];

const zeroKinds = () => Object.fromEntries(COST_KINDS.map((k) => [k, 0])) as Record<CostKind, number>;
/** What the per-type and per-currency tables count, so both add up to the same amount. */
const COMMISSION_KINDS = new Set<CostKind>(["commissions", "exchangeFees"]);

function ranked(map: Map<string, number>) {
  return [...map.entries()]
    .filter(([, amount]) => Math.abs(amount) >= 0.005)
    .map(([name, amount]) => ({ name, amount }))
    .sort((a, b) => b.amount - a.amount);
}

/** Costs over [from, to], both ISO dates, inclusive. */
export function summarizeCosts(days: DayCosts[], from: string, to: string): CostSummary {
  const inPeriod = days.filter((d) => d.date >= from && d.date <= to);
  const multiYear = inPeriod.length > 0 && inPeriod[0].date.slice(0, 4) !== inPeriod[inPeriod.length - 1].date.slice(0, 4);
  const bucketOf = (date: string) => (multiYear ? date.slice(0, 4) : date.slice(0, 7));

  const byKind = zeroKinds();
  const byGroup = new Map<string, number>();
  const byCurrency = new Map<string, number>();
  const buckets = new Map<string, CostBucket>();
  const running = zeroKinds();
  const snapshots: { date: string; byKind: Record<CostKind, number> }[] = [];
  let tradedValue = 0;
  let navSum = 0;
  let navDays = 0;

  for (const d of inPeriod) {
    const label = bucketOf(d.date);
    const bucket = buckets.get(label) ?? { label, byKind: zeroKinds(), total: 0, tradedValue: 0 };
    buckets.set(label, bucket);
    bucket.tradedValue += d.tradedValue;
    tradedValue += d.tradedValue;
    if (d.nav > 0) {
      navSum += d.nav;
      navDays += 1;
    }
    for (const item of d.items) {
      byKind[item.kind] += item.amount;
      running[item.kind] += item.amount;
      bucket.byKind[item.kind] += item.amount;
      bucket.total += item.amount;
      if (COMMISSION_KINDS.has(item.kind)) {
        byGroup.set(item.group ?? "Other", (byGroup.get(item.group ?? "Other") ?? 0) + item.amount);
        byCurrency.set(item.currency, (byCurrency.get(item.currency) ?? 0) + item.amount);
      }
    }
    snapshots.push({ date: d.date, byKind: { ...running } });
  }

  const total = COST_KINDS.reduce((n, k) => n + byKind[k], 0);
  const averageNav = navDays > 0 ? navSum / navDays : 0;
  return {
    byKind,
    total,
    tradedValue,
    averageNav,
    ofTradedValue: tradedValue > 0 ? total / tradedValue : null,
    ofAverageNav: averageNav > 0 ? total / averageNav : null,
    commissionsByGroup: ranked(byGroup) as { name: CostGroup; amount: number }[],
    commissionsByCurrency: ranked(byCurrency),
    buckets: [...buckets.values()],
    bucketUnit: multiYear ? "year" : "month",
    lines: chartLines(snapshots, byKind),
    coverage: {
      days: inPeriod.length,
      taxesReported: inPeriod.some((d) => d.taxesReported),
      feesUnbundled: inPeriod.some((d) => d.feesUnbundled),
    },
  };
}

function chartLines(snapshots: { date: string; byKind: Record<CostKind, number> }[], byKind: Record<CostKind, number>) {
  const paid = (kinds: CostKind[]) => kinds.some((k) => Math.abs(byKind[k]) >= 0.005);
  const groups = CHART_GROUPS.filter((g) => paid(g.kinds));
  if (groups.length === 0) return [];
  const line = (name: string, kinds: readonly CostKind[]) => ({
    name,
    points: snapshots.map((s) => ({ date: s.date, value: kinds.reduce((n, k) => n + s.byKind[k], 0) })),
  });
  const total = line("All costs", COST_KINDS);
  return groups.length === 1 ? [total] : [total, ...groups.map((g) => line(g.name, g.kinds))];
}
