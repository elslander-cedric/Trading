/** Pure maths for comparing the Account's return with a market index. */

export type Close = { date: string; close: number }; // ISO date

/** The closes of daily bars (dated YYYY-MM-DD, as the backend sends them) from `since` on. */
export function barsToCloses(bars: { date: string; close: number }[], since: string): Close[] {
  return bars.filter((bar) => bar.date >= since).map((bar) => ({ date: bar.date, close: bar.close }));
}

/** The ISO date one year before `now`, in UTC. */
export function oneYearBefore(now: Date): string {
  return new Date(Date.UTC(now.getUTCFullYear() - 1, now.getUTCMonth(), now.getUTCDate())).toISOString().slice(0, 10);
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
