// PROTOTYPE: risk measures from a daily cumulative-return series. Throwaway, but liftable.

export type CumPoint = { date: string; value: number }; // cumulative return since start

export type RiskStats = {
  maxDrawdown: number;
  peakDate: string;
  troughDate: string;
  recoveredDate: string | null;
  volatility: number; // annualised
  sharpe: number; // annualised, risk-free rate taken as 0
  bestDay: { date: string; value: number };
  worstDay: { date: string; value: number };
  positiveDays: number; // fraction
};

const TRADING_DAYS = 252;

export function dailyReturns(points: CumPoint[]): CumPoint[] {
  return points.slice(1).map((p, i) => ({ date: p.date, value: (1 + p.value) / (1 + points[i].value) - 1 }));
}

export function drawdowns(points: CumPoint[]): CumPoint[] {
  let peak = -Infinity;
  return points.map((p) => {
    const wealth = 1 + p.value;
    peak = Math.max(peak, wealth);
    return { date: p.date, value: wealth / peak - 1 };
  });
}

const std = (xs: number[]) => {
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1));
};

export function rollingVolatility(points: CumPoint[], window = 21): CumPoint[] {
  const r = dailyReturns(points);
  return r.slice(window - 1).map((p, i) => ({ date: p.date, value: std(r.slice(i, i + window).map((x) => x.value)) * Math.sqrt(TRADING_DAYS) }));
}

export function riskStats(points: CumPoint[]): RiskStats {
  const dd = drawdowns(points);
  const trough = dd.reduce((a, b) => (b.value < a.value ? b : a));
  const troughIndex = dd.indexOf(trough);
  let peakIndex = troughIndex;
  while (peakIndex > 0 && dd[peakIndex].value < 0) peakIndex--;
  const recovered = dd.slice(troughIndex).find((p) => p.value >= 0) ?? null;

  const r = dailyReturns(points);
  const values = r.map((x) => x.value);
  const vol = std(values) * Math.sqrt(TRADING_DAYS);
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return {
    maxDrawdown: trough.value,
    peakDate: dd[peakIndex].date,
    troughDate: trough.date,
    recoveredDate: recovered?.date ?? null,
    volatility: vol,
    sharpe: vol ? (mean * TRADING_DAYS) / vol : 0,
    bestDay: r.reduce((a, b) => (b.value > a.value ? b : a)),
    worstDay: r.reduce((a, b) => (b.value < a.value ? b : a)),
    positiveDays: values.filter((v) => v > 0).length / values.length,
  };
}
