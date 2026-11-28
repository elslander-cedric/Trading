"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";

type Point = { date: string; value: number };
type Props = {
  title: string;
  points: Point[];
  format: { kind: "percent" } | { kind: "money"; currency: string };
  /** Draw a baseline at zero (for returns). */
  zeroLine?: boolean;
};

/** Drawn in real pixels (width measured) so text and strokes never scale. */
const H = 200;
const PAD = { top: 12, right: 12, bottom: 28, left: 64 };

function formatValue(v: number, f: Props["format"], compact = false): string {
  if (f.kind === "percent") {
    return new Intl.NumberFormat("nl-BE", {
      style: "percent",
      signDisplay: "exceptZero",
      minimumFractionDigits: compact ? 0 : 2,
      maximumFractionDigits: compact ? 0 : 2,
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

export function LineChart({ title, points, format, zeroLine }: Props) {
  const [active, setActive] = useState<number | null>(null);
  const [W, setW] = useState(600);
  const ref = useRef<HTMLElement>(null);
  const titleId = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setW(Math.max(240, Math.round(entry.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const geo = useMemo(() => {
    const values = points.map((p) => p.value);
    const ticks = niceTicks(Math.min(...values, zeroLine ? 0 : Infinity), Math.max(...values, zeroLine ? 0 : -Infinity));
    const lo = ticks[0];
    const hi = ticks[ticks.length - 1];
    const x = (i: number) => PAD.left + (i / Math.max(points.length - 1, 1)) * (W - PAD.left - PAD.right);
    const y = (v: number) => PAD.top + (1 - (v - lo) / (hi - lo || 1)) * (H - PAD.top - PAD.bottom);
    const path = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join("");
    // One x label per quarter: the first point of Jan/Apr/Jul/Oct.
    const xLabels = points
      .map((p, i) => ({ i, month: p.date.slice(0, 7) }))
      .filter((d, k, all) => (k === 0 || all[k - 1].month !== d.month) && [0, 3, 6, 9].includes(Number(d.month.slice(5)) - 1));
    return { ticks, x, y, path, xLabels };
  }, [points, zeroLine, W]);

  if (points.length < 2) return null;
  const last = points[points.length - 1];
  const shown = active === null ? null : points[active];

  const pick = (clientX: number, rect: DOMRect) => {
    const svgX = ((clientX - rect.left) / rect.width) * W;
    const t = (svgX - PAD.left) / (W - PAD.left - PAD.right);
    setActive(Math.max(0, Math.min(points.length - 1, Math.round(t * (points.length - 1)))));
  };

  return (
    <figure ref={ref} className="viz relative" aria-labelledby={titleId}>
      <figcaption id={titleId} className="mb-1 flex items-baseline justify-between gap-4">
        <span className="text-sm font-medium">{title}</span>
        <span className="text-sm text-[var(--text-secondary)]">
          {formatValue(last.value, format)} on {formatDate(last.date, { day: "numeric", month: "short", year: "numeric" })}
        </span>
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width={W}
        height={H}
        className="block touch-none select-none outline-none focus-visible:ring-2 focus-visible:ring-[var(--series-1)]"
        role="img"
        aria-label={`${title}: ${formatValue(points[0].value, format)} to ${formatValue(last.value, format)}. Use arrow keys to read values.`}
        tabIndex={0}
        onPointerMove={(e) => pick(e.clientX, e.currentTarget.getBoundingClientRect())}
        onPointerLeave={() => setActive(null)}
        onBlur={() => setActive(null)}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          const step = e.key === "ArrowLeft" ? -1 : 1;
          setActive((a) => Math.max(0, Math.min(points.length - 1, (a ?? points.length - 1) + step)));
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
        <path d={geo.path} fill="none" stroke="var(--series-1)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {active !== null && (
          <g pointerEvents="none">
            <line x1={geo.x(active)} x2={geo.x(active)} y1={PAD.top} y2={H - PAD.bottom} stroke="var(--text-secondary)" strokeWidth={1} />
            <circle cx={geo.x(active)} cy={geo.y(points[active].value)} r={4.5} fill="var(--series-1)" stroke="var(--background)" strokeWidth={2} />
          </g>
        )}
      </svg>
      {shown && active !== null && (
        <div
          className="pointer-events-none absolute top-6 rounded-md border border-[var(--grid)] bg-[var(--background)] px-2.5 py-1.5 text-xs shadow-sm"
          style={{
            left: `${(geo.x(active) / W) * 100}%`,
            transform: `translateX(${geo.x(active) > W * 0.7 ? "calc(-100% - 10px)" : "10px"})`,
          }}
          role="status"
        >
          <div className="font-semibold">{formatValue(shown.value, format)}</div>
          <div className="text-[var(--text-secondary)]">{formatDate(shown.date, { weekday: "short", day: "numeric", month: "short", year: "numeric" })}</div>
        </div>
      )}
    </figure>
  );
}
