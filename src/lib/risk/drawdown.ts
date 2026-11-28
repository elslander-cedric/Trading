/** Drawdown: how far the Account is below its highest point so far. Validated with the risk prototype. */

export type CumPoint = { date: string; value: number }; // cumulative return since the start

export function drawdowns(points: CumPoint[]): CumPoint[] {
  let peak = -Infinity;
  return points.map((p) => {
    const wealth = 1 + p.value;
    peak = Math.max(peak, wealth);
    return { date: p.date, value: wealth / peak - 1 };
  });
}

export type Fall = { depth: number; peakDate: string; troughDate: string; recoveredDate: string | null };

/** The largest fall from a high to a later low, or null if the series never fell. */
export function deepestFall(points: CumPoint[]): Fall | null {
  const dd = drawdowns(points);
  if (dd.length === 0) return null;
  let trough = 0;
  dd.forEach((p, i) => {
    if (p.value < dd[trough].value) trough = i;
  });
  if (dd[trough].value >= 0) return null;

  let peak = trough;
  while (peak > 0 && dd[peak].value < 0) peak--;
  const recovered = dd.slice(trough).find((p) => p.value >= -1e-12);
  return { depth: dd[trough].value, peakDate: dd[peak].date, troughDate: dd[trough].date, recoveredDate: recovered?.date ?? null };
}
