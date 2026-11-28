"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";

type Point = { date: string; value: number };
/** `color` pins a series to a colour, so it keeps it when other series come and go. */
export type ChartSeries = { name: string; points: Point[]; color?: string };
type Props = {
  title: string;
  /** Up to five series. The first one sets the date axis; others are matched to it by date. */
  series: ChartSeries[];
  format: { kind: "percent" } | { kind: "money"; currency: string };
  /** Draw a baseline at zero (for returns). */
  zeroLine?: boolean;
};

/** Drawn in real pixels (width measured) so text and strokes never scale. */
const H = 220;
const COLORS = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)", "var(--series-5)"];

function formatValue(v: number, f: Props["format"], compact = false): string {
  if (f.kind === "percent") {
    return new Intl.NumberFormat("nl-BE", {
      style: "percent",
      signDisplay: "exceptZero",
      // Axis ticks can fall on half percents (e.g. 2,5%); keep one decimal for those.
      minimumFractionDigits: compact ? 0 : 2,
      maximumFractionDigits: compact ? 1 : 2,
    }).format(v);
  }
  return new Intl.NumberFormat("nl-BE", {
    style: "currency",
    currency: f.currency,
    notation: compact ? "compact" : "standard",
    maximumFractionDigits: compact ? 1 : 2,
  }).format(v);
}

const formatDate = (iso: string, opts: Intl.DateTimeFormatOptions) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("nl-BE", { timeZone: "UTC", ...opts });

/** Roughly four round tick values covering [min, max]. */
function niceTicks(min: number, max: number): number[] {
  const span = max - min || Math.abs(max) || 1;
  const raw = span / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const ticks = [];
  for (let t = Math.floor(min / step) * step; t <= max + step * 0.001; t += step) ticks.push(Number(t.toPrecision(12)));
  if (ticks[ticks.length - 1] < max) ticks.push(ticks[ticks.length - 1] + step);
  return ticks;
}

/** End-of-line labels, nudged apart so lines that finish close together stay readable. */
function endLabels(items: { name: string; value: number | null; y: number | null }[], gap = 14) {
  const placed = items
    .filter((i): i is { name: string; value: number; y: number } => i.value !== null && i.y !== null)
    .sort((a, b) => a.y - b.y)
    .map((i) => ({ ...i }));
  for (let k = 1; k < placed.length; k++) {
    if (placed[k].y - placed[k - 1].y < gap) placed[k].y = placed[k - 1].y + gap;
  }
  return placed;
}

export function LineChart({ title, series, format, zeroLine }: Props) {
  const [active, setActive] = useState<number | null>(null);
  const [W, setW] = useState(600);
  const ref = useRef<HTMLElement>(null);
  const titleId = useId();
  const multi = series.length > 1;
  const PAD = { top: 12, right: multi ? 120 : 12, bottom: 28, left: 64 };

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setW(Math.max(280, Math.round(entry.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const dates = useMemo(() => series[0]?.points.map((p) => p.date) ?? [], [series]);
  // value[seriesIndex][dateIndex], null where a series has no point for that date.
  const values = useMemo(
    () =>
      series.map((s) => {
        const byDate = new Map(s.points.map((p) => [p.date, p.value]));
        return dates.map((d) => byDate.get(d) ?? null);
      }),
    [series, dates],
  );

  const geo = useMemo(() => {
    const all = values.flat().filter((v): v is number => v !== null);
    const ticks = niceTicks(Math.min(...all, zeroLine ? 0 : Infinity), Math.max(...all, zeroLine ? 0 : -Infinity));
    const lo = ticks[0];
    const hi = ticks[ticks.length - 1];
    const x = (i: number) => PAD.left + (i / Math.max(dates.length - 1, 1)) * (W - PAD.left - PAD.right);
    const y = (v: number) => PAD.top + (1 - (v - lo) / (hi - lo || 1)) * (H - PAD.top - PAD.bottom);
    const paths = values.map((vs) => {
      let d = "";
      let pen = false;
      vs.forEach((v, i) => {
        if (v === null) return void (pen = false);
        d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
        pen = true;
      });
      return d;
    });
    // One x label per quarter: the first point of Jan/Apr/Jul/Oct.
    const xLabels = dates
      .map((date, i) => ({ i, month: date.slice(0, 7) }))
      .filter((d, k, all) => (k === 0 || all[k - 1].month !== d.month) && [0, 3, 6, 9].includes(Number(d.month.slice(5)) - 1));
    return { ticks, x, y, paths, xLabels };
  }, [values, dates, zeroLine, W, PAD.left, PAD.right, PAD.top, PAD.bottom]);

  if (dates.length < 2) return null;
  const lastIndex = dates.length - 1;
  const lastOf = (k: number) => [...values[k]].reverse().find((v) => v !== null) ?? null;

  const pick = (clientX: number, rect: DOMRect) => {
    const t = (clientX - rect.left - PAD.left) / (W - PAD.left - PAD.right);
    setActive(Math.max(0, Math.min(lastIndex, Math.round(t * lastIndex))));
  };

  const summary = series.map((s, k) => `${s.name} ${formatValue(lastOf(k) ?? 0, format)}`).join(", ");

  return (
    <figure ref={ref} className="viz relative" aria-labelledby={titleId}>
      <figcaption id={titleId} className="mb-1 flex flex-wrap items-baseline justify-between gap-x-4">
        <span className="text-sm font-medium">{title}</span>
        {!multi && (
          <span className="text-sm text-[var(--text-secondary)]">
            {formatValue(values[0][lastIndex] ?? 0, format)} on {formatDate(dates[lastIndex], { day: "numeric", month: "short", year: "numeric" })}
          </span>
        )}
      </figcaption>
      {multi && (
        <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {series.map((s, k) => (
            <li key={s.name} className="flex items-center gap-2">
              <span className="inline-block h-0.5 w-5 rounded" style={{ background: series[k].color ?? COLORS[k] }} />
              {s.name}
            </li>
          ))}
        </ul>
      )}
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width={W}
        height={H}
        className="block touch-none select-none outline-none focus-visible:ring-2 focus-visible:ring-[var(--series-1)]"
        role="img"
        aria-label={`${title}: ${summary}. Use arrow keys to read values.`}
        tabIndex={0}
        onPointerMove={(e) => pick(e.clientX, e.currentTarget.getBoundingClientRect())}
        onPointerLeave={() => setActive(null)}
        onBlur={() => setActive(null)}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          const step = e.key === "ArrowLeft" ? -1 : 1;
          setActive((a) => Math.max(0, Math.min(lastIndex, (a ?? lastIndex) + step)));
        }}
      >
        {geo.ticks.map((t) => (
          <g key={t}>
            <line
              x1={PAD.left}
              x2={W - PAD.right}
              y1={geo.y(t)}
              y2={geo.y(t)}
              stroke="var(--grid)"
              strokeWidth={zeroLine && t === 0 ? 1.5 : 1}
              strokeOpacity={zeroLine && t === 0 ? 1 : 0.6}
            />
            <text x={PAD.left - 8} y={geo.y(t)} dy="0.32em" textAnchor="end" className="fill-[var(--text-secondary)] text-[11px]">
              {formatValue(t, format, true)}
            </text>
          </g>
        ))}
        {geo.xLabels.map(({ i, month }) => (
          <text key={month} x={geo.x(i)} y={H - 8} textAnchor="middle" className="fill-[var(--text-secondary)] text-[11px]">
            {formatDate(`${month}-01`, { month: "short", year: "2-digit" })}
          </text>
        ))}
        {/* Draw the Account last so it sits on top. */}
        {[...geo.paths.keys()].reverse().map((k) => (
          <path key={k} d={geo.paths[k]} fill="none" stroke={series[k].color ?? COLORS[k]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        ))}
        {multi &&
          endLabels(series.map((s, k) => ({ name: s.name, value: lastOf(k), y: lastOf(k) === null ? null : geo.y(lastOf(k)!) }))).map((l) => (
            <text key={l.name} x={W - PAD.right + 8} y={l.y} dy="0.32em" className="fill-[var(--foreground)] text-[11px]">
              {formatValue(l.value, format, false)} {l.name.split(" (")[0]}
            </text>
          ))}
        {active !== null && (
          <g pointerEvents="none">
            <line x1={geo.x(active)} x2={geo.x(active)} y1={PAD.top} y2={H - PAD.bottom} stroke="var(--text-secondary)" strokeWidth={1} />
            {values.map((vs, k) =>
              vs[active] === null ? null : (
                <circle key={k} cx={geo.x(active)} cy={geo.y(vs[active]!)} r={4.5} fill={series[k].color ?? COLORS[k]} stroke="var(--background)" strokeWidth={2} />
              ),
            )}
          </g>
        )}
      </svg>
      {active !== null && (
        <div
          className="pointer-events-none absolute top-8 rounded-md border border-[var(--grid)] bg-[var(--background)] px-2.5 py-1.5 text-xs shadow-sm"
          style={{
            left: `${(geo.x(active) / W) * 100}%`,
            transform: `translateX(${geo.x(active) > W * 0.6 ? "calc(-100% - 10px)" : "10px"})`,
          }}
          role="status"
        >
          <div className="mb-0.5 text-[var(--text-secondary)]">
            {formatDate(dates[active], { weekday: "short", day: "numeric", month: "short", year: "numeric" })}
          </div>
          {series.map((s, k) => (
            <div key={s.name} className="flex items-center gap-2">
              {multi && <span className="inline-block h-0.5 w-3" style={{ background: series[k].color ?? COLORS[k] }} />}
              <span className="font-semibold">{values[k][active] === null ? "—" : formatValue(values[k][active]!, format)}</span>
              {multi && <span className="text-[var(--text-secondary)]">{s.name}</span>}
            </div>
          ))}
        </div>
      )}
    </figure>
  );
}
