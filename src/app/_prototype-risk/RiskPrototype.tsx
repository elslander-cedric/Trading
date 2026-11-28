"use client";
// PROTOTYPE: risk view inside the Performance tab, switchable via ?risk=A|B|C. Throwaway.
// Question: how should drawdown and volatility be shown for the Account?
import { useSearchParams } from "next/navigation";
import { LineChart } from "@/components/LineChart";
import { PrototypeSwitcher } from "@/components/PrototypeSwitcher";
import type { CumPoint, RiskStats } from "./risk";

export type RiskSeries = { name: string; stats: RiskStats; drawdowns: CumPoint[]; rollingVol: CumPoint[] };

const VARIANTS = [
  { key: "A", name: "Drawdown chart" },
  { key: "B", name: "Risk scorecard" },
  { key: "C", name: "Rolling volatility" },
];

const pct = (v: number, d = 1, signed = false) =>
  new Intl.NumberFormat("nl-BE", { style: "percent", minimumFractionDigits: d, maximumFractionDigits: d, signDisplay: signed ? "exceptZero" : "auto" }).format(v);
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("nl-BE", { timeZone: "UTC", day: "numeric", month: "short", year: "2-digit" });

export function RiskPrototype({ series }: { series: RiskSeries[] }) {
  const variant = useSearchParams().get("risk");
  if (!variant || series.length === 0) return null;
  const you = series[0];

  return (
    <div className="mt-8 rounded-lg border-2 border-dashed border-fuchsia-500/50 p-4">
      <h3 className="mb-3 text-sm font-medium">
        Risk <span className="opacity-50">· prototype {variant}</span>
      </h3>

      {variant === "A" && (
        <div className="space-y-2">
          <p className="text-sm">
            Deepest fall: <strong>{pct(you.stats.maxDrawdown, 1)}</strong> from {day(you.stats.peakDate)} to {day(you.stats.troughDate)},{" "}
            {you.stats.recoveredDate ? `back at the previous high on ${day(you.stats.recoveredDate)}` : "not yet back at the previous high"}.
          </p>
          <LineChart
            title="How far below its previous high, each day"
            series={series.map((s) => ({ name: s.name, points: s.drawdowns }))}
            format={{ kind: "percent" }}
            zeroLine
          />
        </div>
      )}

      {variant === "B" && (
        <table className="w-full text-sm">
          <thead className="text-xs uppercase tracking-wide opacity-60">
            <tr>
              <th className="py-1.5 text-left font-medium">Measure</th>
              {series.map((s) => (
                <th key={s.name} className="py-1.5 text-right font-medium">{s.name}</th>
              ))}
              <th className="py-1.5 pl-4 text-left font-medium">What it means</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-current/10">
            {[
              { label: "Deepest fall", get: (r: RiskStats) => pct(r.maxDrawdown), help: "Largest drop from a high to a later low" },
              { label: "Volatility", get: (r: RiskStats) => pct(r.volatility), help: "How much daily returns swing, per year" },
              { label: "Sharpe ratio", get: (r: RiskStats) => r.sharpe.toLocaleString("nl-BE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }), help: "Return per unit of volatility (risk-free rate taken as 0)" },
              { label: "Best day", get: (r: RiskStats) => `${pct(r.bestDay.value, 1, true)} (${day(r.bestDay.date)})`, help: "" },
              { label: "Worst day", get: (r: RiskStats) => `${pct(r.worstDay.value, 1, true)} (${day(r.worstDay.date)})`, help: "" },
              { label: "Days up", get: (r: RiskStats) => pct(r.positiveDays, 0), help: "Share of trading days with a gain" },
            ].map((row) => (
              <tr key={row.label}>
                <td className="py-1.5 font-medium">{row.label}</td>
                {series.map((s) => (
                  <td key={s.name} className="py-1.5 text-right tabular-nums">{row.get(s.stats)}</td>
                ))}
                <td className="py-1.5 pl-4 text-xs opacity-60">{row.help}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {variant === "C" && (
        <div className="space-y-2">
          <p className="text-sm">
            Volatility over the year: <strong>{pct(you.stats.volatility)}</strong>. The line shows it over each past month (21 trading days), as a yearly rate.
          </p>
          <LineChart
            title="Volatility over the past month, per year"
            series={series.map((s) => ({ name: s.name, points: s.rollingVol }))}
            format={{ kind: "percent" }}
          />
        </div>
      )}

      <p className="mt-3 text-xs opacity-60">From the 12-month daily series: your time-weighted return and the MSCI World ETF (IWDA).</p>
      <PrototypeSwitcher param="risk" title="Risk" variants={VARIANTS} />
    </div>
  );
}
