/** Pure maths for comparing the Account's return with a market index. */

export type Close = { date: string; close: number }; // ISO date
export type RawHistory = { data?: { t: number; c: number }[] };

export function historyToCloses(raw: RawHistory): Close[] {
  return (raw.data ?? []).map((bar) => ({ date: new Date(bar.t).toISOString().slice(0, 10), close: bar.c }));
}

/**
 * The index's cumulative return on each of the Account's dates, starting at 0 on the
 * first date the index has a price for. Days without a close (holidays, other exchange
 * calendars) carry the previous close forward, so both series share one date axis.
 */
export function cumulativeOnDates(closes: Close[], dates: string[]): { date: string; value: number }[] {
  const sorted = [...closes].sort((a, b) => a.date.localeCompare(b.date));
  const out: { date: string; value: number }[] = [];
  let next = 0;
  let last: number | null = null;
  let base: number | null = null;
  for (const date of dates) {
    while (next < sorted.length && sorted[next].date <= date) last = sorted[next++].close;
    if (last === null) continue;
    base ??= last;
    out.push({ date, value: last / base - 1 });
  }
  return out;
}
