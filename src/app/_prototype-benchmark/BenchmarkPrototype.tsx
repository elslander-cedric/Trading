// PROTOTYPE: benchmark comparison inside the Performance section, switchable via ?bench=A|B|C. Throwaway.
// Question: how should the Account's time-weighted return be compared with market indexes?
import { PrototypeSwitcher } from "@/components/PrototypeSwitcher";
import type { Performance } from "@/lib/portfolio/analytics";
import { PERIODS, cumulativeOnDates, monthlyReturns, periodReturns, type Series } from "./compute";
import { loadBenchmarks } from "./load";
import { MultiLineChart } from "./MultiLineChart";

const VARIANTS = [
  { key: "A", name: "Lines from 0%" },
  { key: "B", name: "Ahead or behind, per month" },
  { key: "C", name: "Scorecard" },
];

const pct = (v: number | null, d = 1) =>
  v === null
    ? "—"
    : new Intl.NumberFormat("nl-BE", { style: "percent", signDisplay: "exceptZero", minimumFractionDigits: d, maximumFractionDigits: d }).format(v);

export async function BenchmarkPrototype({ variant, performance }: { variant: string; performance: Performance }) {
  let benchmarks;
  try {
    benchmarks = await loadBenchmarks();
  } catch (e) {
    return <p className="text-sm text-amber-600">Benchmark prototype: could not load index prices ({e instanceof Error ? e.message : "error"}).</p>;
  }
  const dates = performance.points.map((p) => p.date);
  const you: Series = { name: "Your Account (TWR)", points: performance.points.map((p) => ({ date: p.date, value: p.cumulativeReturn })) };
  const series: Series[] = [you, ...benchmarks.map((b) => ({ name: b.name, points: cumulativeOnDates(b.closes, dates) }))];

  return (
    <div className="mt-6 rounded-lg border-2 border-dashed border-fuchsia-500/50 p-4">
      <h3 className="mb-3 text-sm font-medium">
        Compared with the market <span className="opacity-50">· prototype {variant}</span>
      </h3>
      {variant === "A" && <MultiLineChart series={series} />}
      {variant === "B" && <AheadBehind you={you} index={series[1]} />}
      {variant === "C" && <Scorecard series={series} />}
      <p className="mt-3 text-xs opacity-60">
        Indexes are accumulating EUR-listed ETFs (IWDA on Euronext Amsterdam, SXR8 on Xetra), so their price includes reinvested dividends.
      </p>
      <PrototypeSwitcher param="bench" title="Benchmark" variants={VARIANTS} />
    </div>
  );
}

/** B: per month, how far the Account was ahead of (or behind) MSCI World. */
function AheadBehind({ you, index }: { you: Series; index: Series }) {
  const mine = monthlyReturns(you.points);
  const theirs = new Map(monthlyReturns(index.points).map((m) => [m.month, m.value]));
  const rows = mine.map((m) => ({ month: m.month, you: m.value, index: theirs.get(m.month) ?? null }))
    .map((r) => ({ ...r, diff: r.index === null ? null : r.you - r.index }));
  const max = Math.max(...rows.map((r) => Math.abs(r.diff ?? 0)), 0.01);
  const ahead = rows.filter((r) => (r.diff ?? 0) > 0).length;

  return (
    <div>
      <p className="mb-3 text-sm">
        Ahead of {index.name} in <strong>{ahead}</strong> of {rows.length} months.
      </p>
      <div className="space-y-1">
        {rows.map((r) => (
          <div key={r.month} className="grid grid-cols-[4rem_1fr_1fr_9rem] items-center gap-2 text-sm" title={`You ${pct(r.you)} · index ${pct(r.index)}`}>
            <span className="opacity-60">{r.month}</span>
            <div className="flex justify-end">
              {(r.diff ?? 0) < 0 && <div className="h-3 rounded-l bg-[var(--series-2)]" style={{ width: `${(Math.abs(r.diff!) / max) * 100}%` }} />}
            </div>
            <div>{(r.diff ?? 0) > 0 && <div className="h-3 rounded-r bg-[var(--series-1)]" style={{ width: `${(r.diff! / max) * 100}%` }} />}</div>
            <span className="text-right tabular-nums">
              {pct(r.diff, 1)} <span className="opacity-50">({pct(r.you)} vs {pct(r.index)})</span>
            </span>
          </div>
        ))}
      </div>
      <div className="mt-2 grid grid-cols-[4rem_1fr_1fr_9rem] text-xs opacity-60">
        <span />
        <span className="text-right">◀ behind</span>
        <span>ahead ▶</span>
      </div>
      <style>{`:root{--series-2:#eb6834}@media (prefers-color-scheme: dark){:root{--series-2:#d95926}}`}</style>
    </div>
  );
}

/** C: a table of period returns, Account vs indexes, with the difference. */
function Scorecard({ series }: { series: Series[] }) {
  const returns = series.map((s) => ({ name: s.name, r: periodReturns(s.points) }));
  const you = returns[0];
  return (
    <table className="w-full text-sm">
      <thead className="text-xs uppercase tracking-wide opacity-60">
        <tr>
          <th className="py-1.5 text-left font-medium">Period</th>
          {returns.map((s) => (
            <th key={s.name} className="py-1.5 text-right font-medium">{s.name}</th>
          ))}
          <th className="py-1.5 text-right font-medium">You vs MSCI World</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-current/10">
        {PERIODS.map((p) => {
          const diff = you.r[p.key] !== null && returns[1]?.r[p.key] != null ? you.r[p.key]! - returns[1].r[p.key]! : null;
          return (
            <tr key={p.key}>
              <td className="py-1.5">{p.key}</td>
              {returns.map((s) => (
                <td key={s.name} className="py-1.5 text-right tabular-nums">{pct(s.r[p.key] ?? null)}</td>
              ))}
              <td className="py-1.5 text-right font-semibold tabular-nums">
                {diff === null ? "—" : `${diff >= 0 ? "▲" : "▼"} ${pct(diff)}`}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
