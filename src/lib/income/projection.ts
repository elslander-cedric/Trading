import type { FlexDay } from "../flex/flex";

/**
 * Projected dividend income: an estimate built from past payments in the Flex history and
 * the Instruments held now. IBKR has no endpoint for it. Each held Instrument is assumed to
 * keep paying at the rhythm and per-share amount of its past payments. Pure.
 */

type Attrs = Record<string, string | undefined>;

/** One dividend payment of one Instrument on one day: dividends and payments in lieu together, before withholding tax. */
export type DividendPayment = {
  /** The conid, or the symbol when Flex gave none. */
  key: string;
  symbol: string;
  date: string; // ISO
  currency: string;
  amount: number;
  /** From IBKR's description ("USD 0.25 PER SHARE"); null when it names none. */
  perShare: number | null;
  /** Base Currency per unit of `currency` on the payment day, as Flex reported it. */
  fxRateToBase: number;
};

/** One held Instrument. Quantity and value are null when the source does not give them. */
export type HeldInstrument = {
  conid: string;
  symbol: string;
  /** The Position's own currency, which `value` is in. May differ from the dividend's. */
  currency: string;
  quantity: number | null;
  value: number | null;
};

export type Frequency = { perYear: 12 | 4 | 2 | 1; label: string; /** Only one payment seen, so annual is a guess. */ guessed: boolean };

export type InstrumentProjection = {
  key: string;
  symbol: string;
  /** The dividend's currency. */
  currency: string;
  frequency: Frequency;
  paymentsSeen: number;
  last: { date: string; amount: number; perShare: number | null };
  /** "per-share": the last per-share amount × today's quantity. "last-payment": the last payment repeated. */
  basis: "per-share" | "last-payment";
  perPayment: number;
  /** Expected pay months in the window, YYYY-MM. */
  months: string[];
  income: number;
  /** Null when there is no exchange rate for the dividend's currency. */
  incomeBase: number | null;
  /** Projected income over the Position's current value; null when the value is unknown. */
  yield: number | null;
};

export type StoppedInstrument = { key: string; symbol: string; lastDate: string; frequency: Frequency };

export type DividendProjection = {
  /** The 12 months of the window, from the current month, YYYY-MM. */
  window: { from: string; to: string };
  months: { month: string; totalBase: number; items: { symbol: string; base: number }[] }[];
  instruments: InstrumentProjection[];
  /** Held, paid before, but the last payment is so long ago that it looks stopped: not projected. */
  stopped: StoppedInstrument[];
  /** Held Instruments with no dividend in the history (accumulating funds, non-payers). */
  nonPayers: string[];
  totalBase: number;
  /** Currencies without an exchange rate; their income is left out of the Base Currency totals. */
  missingRates: string[];
};

const DIVIDEND_TYPES = new Set(["Dividends", "Payment In Lieu Of Dividends"]);
const num = (v: string | undefined) => (v === undefined || v === "" ? 0 : Number(v));
const isoOf = (dateTime: string) => `${dateTime.slice(0, 4)}-${dateTime.slice(4, 6)}-${dateTime.slice(6, 8)}`;

/** The per-share rate in an IBKR dividend description, such as "IUSA(IE0031442068) CASH DIVIDEND USD 0.2135 PER SHARE". */
export function perShareOf(description: string | undefined): { currency: string; amount: number } | null {
  const m = description?.match(/\b([A-Z]{3})\s+(\d+(?:\.\d+)?)\s+PER\s+SHARE\b/i);
  return m ? { currency: m[1].toUpperCase(), amount: Number(m[2]) } : null;
}

/** Every dividend payment in the history, oldest first. Same-day rows (corrections, payments in lieu) are added up. */
export function dividendPayments(days: FlexDay[]): DividendPayment[] {
  const byDay = new Map<string, { payment: DividendPayment; largest: number }>();
  for (const day of days) {
    for (const c of day.cashTransactions as Attrs[]) {
      if (!DIVIDEND_TYPES.has(c.type ?? "") || !c.dateTime) continue;
      const key = c.conid || c.symbol || "";
      if (!key) continue;
      const amount = num(c.amount);
      const date = isoOf(c.dateTime);
      const currency = c.currency ?? "";
      const id = `${key}|${date}|${currency}`;
      const entry = byDay.get(id) ?? {
        payment: { key, symbol: c.symbol ?? key, date, currency, amount: 0, perShare: null, fxRateToBase: num(c.fxRateToBase || "1") },
        largest: 0,
      };
      entry.payment.amount += amount;
      // A reversal and its re-booking share a rate; take it from the largest positive row.
      const rate = perShareOf(c.description);
      if (amount > entry.largest && rate && rate.currency === currency) {
        entry.payment.perShare = rate.amount;
        entry.largest = amount;
      }
      byDay.set(id, entry);
    }
  }
  return [...byDay.values()]
    .map((e) => e.payment)
    .filter((p) => p.amount > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
}

const DAY_MS = 86_400_000;
const daysBetween = (from: string, to: string) => (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS;

/** The frequency from the gaps between the last (up to five) payments' dates, oldest first. */
export function inferFrequency(dates: string[]): Frequency {
  const recent = dates.slice(-5);
  if (recent.length < 2) return { perYear: 1, label: "Annual", guessed: true };
  const gaps = recent.slice(1).map((d, i) => daysBetween(recent[i], d)).sort((a, b) => a - b);
  const median = gaps[Math.floor(gaps.length / 2)];
  if (median <= 45) return { perYear: 12, label: "Monthly", guessed: false };
  if (median <= 135) return { perYear: 4, label: "Quarterly", guessed: false };
  if (median <= 250) return { perYear: 2, label: "Semi-annual", guessed: false };
  return { perYear: 1, label: "Annual", guessed: false };
}

const addMonths = (ym: string, n: number) => {
  const total = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1 + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
};

/** Looks stopped when the last payment is half an interval plus a month overdue. */
export function looksStopped(lastDate: string, frequency: Frequency, today: string): boolean {
  return daysBetween(lastDate, today) > (365 / frequency.perYear) * 1.5 + 31;
}

/**
 * The expected pay months in the 12 months from the current one: the last pay month stepped
 * by the interval. A payment already due but not yet seen is expected this month. At most one
 * year's worth of payments.
 */
export function nextPayMonths(lastDate: string, frequency: Frequency, today: string): string[] {
  const from = today.slice(0, 7);
  const to = addMonths(from, 11);
  const step = 12 / frequency.perYear;
  const months: string[] = [];
  for (let m = addMonths(lastDate.slice(0, 7), step); m <= to; m = addMonths(m, step)) {
    const month = m < from ? from : m;
    if (!months.includes(month)) months.push(month);
  }
  return months.slice(0, frequency.perYear);
}

export function projectDividends(input: {
  payments: DividendPayment[];
  holdings: HeldInstrument[];
  /** Base Currency per unit of each currency. */
  fxToBase: Record<string, number>;
  baseCurrency: string;
  today: string; // ISO
}): DividendProjection {
  const { payments, holdings, today, baseCurrency } = input;
  const from = today.slice(0, 7);
  const window = { from, to: addMonths(from, 11) };
  const rateOf = (currency: string): number | null => (currency === baseCurrency ? 1 : (input.fxToBase[currency] ?? null));

  const bySymbol = new Map<string, string>();
  const byKey = new Map<string, DividendPayment[]>();
  for (const p of payments) {
    byKey.set(p.key, [...(byKey.get(p.key) ?? []), p]);
    bySymbol.set(p.symbol, p.key);
  }

  const instruments: InstrumentProjection[] = [];
  const stopped: StoppedInstrument[] = [];
  const nonPayers: string[] = [];
  const missingRates = new Set<string>();
  for (const h of holdings) {
    const key = byKey.has(h.conid) ? h.conid : bySymbol.get(h.symbol);
    const history = key ? byKey.get(key)! : [];
    if (history.length === 0) {
      nonPayers.push(h.symbol);
      continue;
    }
    // One dividend currency: the last payment's.
    const last = history[history.length - 1];
    const own = history.filter((p) => p.currency === last.currency);
    const frequency = inferFrequency(own.map((p) => p.date));
    if (looksStopped(last.date, frequency, today)) {
      stopped.push({ key: last.key, symbol: h.symbol, lastDate: last.date, frequency });
      continue;
    }
    const perShare = last.perShare !== null && h.quantity !== null;
    const perPayment = perShare ? last.perShare! * h.quantity! : last.amount;
    const months = nextPayMonths(last.date, frequency, today);
    const income = perPayment * months.length;
    const rate = rateOf(last.currency) ?? (last.fxRateToBase || null);
    if (rate === null) missingRates.add(last.currency);
    const incomeBase = rate === null ? null : income * rate;
    const valueRate = rateOf(h.currency);
    const valueBase = h.value !== null && valueRate !== null ? h.value * valueRate : null;
    instruments.push({
      key: last.key,
      symbol: h.symbol,
      currency: last.currency,
      frequency,
      paymentsSeen: own.length,
      last: { date: last.date, amount: last.amount, perShare: last.perShare },
      basis: perShare ? "per-share" : "last-payment",
      perPayment,
      months,
      income,
      incomeBase,
      yield: incomeBase !== null && valueBase ? incomeBase / valueBase : null,
    });
  }
  instruments.sort((a, b) => (b.incomeBase ?? 0) - (a.incomeBase ?? 0));

  const months = Array.from({ length: 12 }, (_, i) => {
    const month = addMonths(from, i);
    const items = instruments
      .filter((p) => p.incomeBase !== null && p.months.includes(month))
      .map((p) => ({ symbol: p.symbol, base: p.incomeBase! / p.months.length }));
    return { month, totalBase: items.reduce((t, x) => t + x.base, 0), items };
  });
  return {
    window,
    months,
    instruments,
    stopped,
    nonPayers: nonPayers.sort(),
    totalBase: months.reduce((t, m) => t + m.totalBase, 0),
    missingRates: [...missingRates],
  };
}
