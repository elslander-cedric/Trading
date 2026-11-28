"use client";
// PROTOTYPE: multi-series line chart for the benchmark prototype. Throwaway.
import { useEffect, useMemo, useRef, useState } from "react";

export type ChartSeries = { name: string; points: { date: string; value: number }[] };

const COLORS = ["var(--series-1)", "var(--series-2)", "var(--series-3)"];
const H = 260;
const PAD = { top: 12, right: 150, bottom: 28, left: 56 };

const pctFmt = (v: number, d = 1) =>
  new Intl.NumberFormat("nl-BE", { style: "percent", signDisplay: "exceptZero", minimumFractionDigits: d, maximumFractionDigits: d }).format(v);
const dateFmt = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("nl-BE", { timeZone: "UTC", ...o });

export function MultiLineChart({ series }: { series: ChartSeries[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(800);
  const [active, setActive] = useState<number | null>(null);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(Math.max(320, Math.round(e.contentRect.width))));
    if (ref.current) ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);

  // The first series (the Account) defines the date axis.
  const dates = series[0].points.map((p) => p.date);
  const geo = useMemo(() => {
    const all = series.flatMap((s) => s.points.map((p) => p.value));
    const lo = Math.min(0, ...all);
    const hi = Math.max(0, ...all);
    const step = (hi - lo) / 4 > 0.05 ? 0.1 : 0.05;
    const ticks: number[] = [];
    for (let t = Math.floor(lo / step) * step; t <= hi + step / 2; t += step) ticks.push(Math.round(t * 1000) / 1000);
    const y0 = ticks[0];
    const y1 = ticks[ticks.length - 1];
    const idx = new Map(dates.map((d, i) => [d, i]));
    const x = (i: number) => PAD.left + (i / Math.max(dates.length - 1, 1)) * (W - PAD.left - PAD.right);
    const y = (v: number) => PAD.top + (1 - (v - y0) / (y1 - y0 || 1)) * (H - PAD.top - PAD.bottom);
    const paths = series.map((s) =>
      s.points
        .filter((p) => idx.has(p.date))
        .map((p, k) => `${k ? "L" : "M"}${x(idx.get(p.date)!).toFixed(1)},${y(p.value).toFixed(1)}`)
        .join(""),
    );
    return { ticks, x, y, paths, idx };
  }, [series, dates, W]);

  const valueAt = (s: ChartSeries, date: string) => [...s.points].reverse().find((p) => p.date <= date)?.value ?? null;

  return (
    <div ref={ref} className="relative">
      <style>{`
        :root { --series-2: #eb6834; --series-3: #1baf7a; }
        @media (prefers-color-scheme: dark) { :root { --series-2: #d95926; --series-3: #199e70; } }
      `}</style>
      <ul className="mb-2 flex flex-wrap gap-4 text-sm">
        {series.map((s, i) => (
          <li key={s.name} className="flex items-center gap-2">
            <span className="inline-block h-0.5 w-5 rounded" style={{ background: COLORS[i] }} />
            {s.name}
          </li>
        ))}
      </ul>
      <svg
        width={W}
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        className="block touch-none select-none"
        role="img"
        aria-label={`Cumulative return compared: ${series.map((s) => `${s.name} ${pctFmt(s.points.at(-1)?.value ?? 0)}`).join(", ")}`}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const t = (e.clientX - r.left - PAD.left) / (W - PAD.left - PAD.right);
          setActive(Math.max(0, Math.min(dates.length - 1, Math.round(t * (dates.length - 1)))));
        }}
        onPointerLeave={() => setActive(null)}
      >
        {geo.ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={W - PAD.right} y1={geo.y(t)} y2={geo.y(t)} stroke="var(--grid)" strokeWidth={t === 0 ? 1.5 : 1} />
            <text x={PAD.left - 8} y={geo.y(t)} dy="0.32em" textAnchor="end" className="fill-[var(--text-secondary)] text-[11px]">
              {pctFmt(t, 0)}
            </text>
          </g>
        ))}
        {geo.paths.map((d, i) => (
          <path key={i} d={d} fill="none" stroke={COLORS[i]} strokeWidth={2} strokeLinejoin="round" />
        ))}
        {series.map((s) => {
          const last = s.points.at(-1);
          if (!last || !geo.idx.has(last.date)) return null;
          return (
            <text key={s.name} x={W - PAD.right + 8} y={geo.y(last.value)} dy="0.32em" className="fill-[var(--foreground)] text-[11px]">
              {pctFmt(last.value)} {s.name.split(" (")[0]}
            </text>
          );
        })}
        {active !== null && <line x1={geo.x(active)} x2={geo.x(active)} y1={PAD.top} y2={H - PAD.bottom} stroke="var(--text-secondary)" />}
      </svg>
      {active !== null && (
        <div
          className="pointer-events-none absolute top-10 rounded-md border border-[var(--grid)] bg-[var(--background)] px-2.5 py-1.5 text-xs shadow-sm"
          style={{ left: Math.min(geo.x(active) + 10, W - 200) }}
        >
          <div className="mb-1 text-[var(--text-secondary)]">{dateFmt(dates[active], { day: "numeric", month: "short", year: "numeric" })}</div>
          {series.map((s, i) => {
            const v = valueAt(s, dates[active]);
            return (
              <div key={s.name} className="flex items-center gap-2">
                <span className="inline-block h-0.5 w-3" style={{ background: COLORS[i] }} />
                <span className="font-semibold">{v === null ? "—" : pctFmt(v, 2)}</span>
                <span className="text-[var(--text-secondary)]">{s.name}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
