// PROTOTYPE: benchmark comparison maths. Throwaway, but small enough to lift if a variant wins.

export type Close = { date: string; close: number }; // ISO date
export type Series = { name: string; points: { date: string; value: number }[] }; // value = cumulative return

/**
 * Cumulative return of an index on each of `dates`, starting at 0 on the first date.
 * Missing days (holidays, different exchange calendars) carry the last known close forward.
 */
export function cumulativeOnDates(closes: Close[], dates: string[]): { date: string; value: number }[] {
  const sorted = [...closes].sort((a, b) => a.date.localeCompare(b.date));
  let i = 0;
  let last: number | null = null;
  let base: number | null = null;
  const out: { date: string; value: number }[] = [];
  for (const d of dates) {
    while (i < sorted.length && sorted[i].date <= d) last = sorted[i++].close;
    if (last === null) continue; // index history starts later than the account series
    base ??= last;
    out.push({ date: d, value: last / base - 1 });
  }
  return out;
}

/** Return between two dates from a cumulative series: (1 + end) / (1 + start) - 1. */
function between(points: { date: string; value: number }[], from: string, to: string): number | null {
  const start = [...points].reverse().find((p) => p.date <= from) ?? points[0];
  const end = [...points].reverse().find((p) => p.date <= to);
  if (!start || !end) return null;
  return (1 + end.value) / (1 + start.value) - 1;
}

export function monthlyReturns(points: { date: string; value: number }[]): { month: string; value: number }[] {
  const lastOfMonth = new Map<string, { date: string; value: number }>();
  for (const p of points) lastOfMonth.set(p.date.slice(0, 7), p);
  const months = [...lastOfMonth.entries()];
  return months.map(([month, p], k) => {
    const prev = k === 0 ? points[0] : months[k - 1][1];
    return { month, value: (1 + p.value) / (1 + prev.value) - 1 };
  });
}

export const PERIODS = [
  { key: "1M", months: 1 },
  { key: "3M", months: 3 },
  { key: "6M", months: 6 },
  { key: "YTD", months: null },
  { key: "12M", months: 12 },
] as const;

export function periodReturns(points: { date: string; value: number }[]): Record<string, number | null> {
  if (points.length === 0) return {};
  const to = points[points.length - 1].date;
  const toDate = new Date(`${to}T00:00:00Z`);
  const result: Record<string, number | null> = {};
  for (const p of PERIODS) {
    let from: string;
    if (p.months === null) from = `${to.slice(0, 4)}-01-01`;
    else {
      const d = new Date(toDate);
      d.setUTCMonth(d.getUTCMonth() - p.months);
      from = d.toISOString().slice(0, 10);
    }
    result[p.key] = between(points, from, to);
  }
  return result;
}
