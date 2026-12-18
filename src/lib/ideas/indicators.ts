import type { BackendBar } from "../backend/market";

/**
 * Technical indicators computed from daily bars. IBKR's API offers no studies, so
 * the app computes them itself. Each series is aligned with its input: entries
 * before an indicator has enough data are null.
 */

export type Bar = { date: string; open: number; high: number; low: number; close: number; volume: number };

/** Bars from the backend, without empty ones. Dates are already YYYY-MM-DD. */
export function toBars(data: BackendBar[] | undefined): Bar[] {
  return (data ?? [])
    .filter((b) => Number.isFinite(b.close) && b.close > 0)
    .map((b) => ({ date: b.date, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume }));
}

/** Exponential moving average, seeded with the simple average of the first `period` values. */
export function ema(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = values.map(() => null);
  if (values.length < period) return out;
  const k = 2 / (period + 1);
  let prev = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  out[period - 1] = prev;
  for (let i = period; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

/** Wilder's smoothing: like an EMA with k = 1 / period, seeded with a simple average. */
function wilder(values: number[], period: number, firstIndex: number): (number | null)[] {
  const out: (number | null)[] = values.map(() => null);
  if (values.length - firstIndex < period) return out;
  let prev = values.slice(firstIndex, firstIndex + period).reduce((a, b) => a + b, 0) / period;
  out[firstIndex + period - 1] = prev;
  for (let i = firstIndex + period; i < values.length; i++) {
    prev = (prev * (period - 1) + values[i]) / period;
    out[i] = prev;
  }
  return out;
}

/** Relative Strength Index (Wilder), 0–100. */
export function rsi(closes: number[], period = 14): (number | null)[] {
  const gains = closes.map((c, i) => (i === 0 ? 0 : Math.max(c - closes[i - 1], 0)));
  const losses = closes.map((c, i) => (i === 0 ? 0 : Math.max(closes[i - 1] - c, 0)));
  const g = wilder(gains, period, 1);
  const l = wilder(losses, period, 1);
  return closes.map((_, i) => {
    const gi = g[i];
    const li = l[i];
    if (gi === null || li === null) return null;
    if (li === 0) return gi === 0 ? 50 : 100;
    return 100 - 100 / (1 + gi / li);
  });
}

/** Average True Range (Wilder), in price units. */
export function atr(bars: Bar[], period = 14): (number | null)[] {
  const tr = bars.map((b, i) =>
    i === 0 ? b.high - b.low : Math.max(b.high - b.low, Math.abs(b.high - bars[i - 1].close), Math.abs(b.low - bars[i - 1].close)),
  );
  return wilder(tr, period, 1);
}

export const last = <T>(xs: (T | null)[]): T | null => (xs.length === 0 ? null : xs[xs.length - 1]);

/** The latest volume as a multiple of the average of the `period` days before it. */
export function volumeRatio(bars: Bar[], period = 20): number | null {
  if (bars.length < period + 1) return null;
  const prior = bars.slice(-period - 1, -1);
  const avg = prior.reduce((a, b) => a + b.volume, 0) / period;
  return avg > 0 ? bars[bars.length - 1].volume / avg : null;
}

/** Low and high of the last `days` bars, and where the latest close sits between them (0 = low, 1 = high). */
export function range(bars: Bar[], days = 252): { low: number; high: number; position: number } | null {
  const window = bars.slice(-days);
  if (window.length === 0) return null;
  const low = Math.min(...window.map((b) => b.low));
  const high = Math.max(...window.map((b) => b.high));
  const close = window[window.length - 1].close;
  return { low, high, position: high > low ? (close - low) / (high - low) : 0.5 };
}
