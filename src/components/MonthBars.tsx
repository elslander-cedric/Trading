"use client";

import { useEffect, useId, useRef, useState } from "react";

/** One bar per month, a single series. Each bar's tooltip lists what it is made of. */
export type MonthBar = { month: string; value: number; items: { name: string; value: number }[] };

const H = 200;
const PAD = { top: 20, right: 12, bottom: 28, left: 64 };
const BAR_MAX = 24;

const monthLabel = (ym: string, long = false) =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("nl-BE", { timeZone: "UTC", month: long ? "long" : "short", year: long ? "numeric" : "2-digit" });

/** Roughly four round tick values from 0 to max. */
function niceTicks(max: number): number[] {
  const raw = (max || 1) / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const ticks = [];
  for (let t = 0; t < max + step * 0.999; t += step) ticks.push(Number(t.toPrecision(12)));
  if (ticks.length < 2) ticks.push(step);
  return ticks;
}

/** A column path with 4px rounded top corners, square at the baseline. */
function column(x: number, w: number, y: number, base: number): string {
  const r = Math.min(4, w / 2, base - y);
  return `M${x},${base}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${base}Z`;
}

export function MonthBars({ title, bars, currency }: { title: string; bars: MonthBar[]; currency: string }) {
  const [active, setActive] = useState<number | null>(null);
  const [W, setW] = useState(600);
  const ref = useRef<HTMLElement>(null);
  const titleId = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setW(Math.max(280, Math.round(entry.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const money = (v: number, compact = false) =>
    new Intl.NumberFormat("nl-BE", {
      style: "currency",
      currency,
      notation: compact ? "compact" : "standard",
      maximumFractionDigits: compact ? 1 : 2,
    }).format(v);

  const ticks = niceTicks(Math.max(...bars.map((b) => b.value), 0));
  const hi = ticks[ticks.length - 1];
  const base = H - PAD.bottom;
  const y = (v: number) => PAD.top + (1 - v / hi) * (base - PAD.top);
  const slot = (W - PAD.left - PAD.right) / Math.max(bars.length, 1);
  const barW = Math.max(4, Math.min(BAR_MAX, slot - 2));
  const x = (i: number) => PAD.left + i * slot + (slot - barW) / 2;
  const summary = bars.map((b) => `${monthLabel(b.month)} ${money(b.value)}`).join(", ");

  return (
    <figure ref={ref} className="viz relative" aria-labelledby={titleId}>
      <figcaption id={titleId} className="mb-1 text-sm font-medium">
        {title}
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width={W}
        height={H}
        className="block touch-none select-none outline-none focus-visible:ring-2 focus-visible:ring-[var(--series-1)]"
        role="img"
        aria-label={`${title}: ${summary}. Use arrow keys to read values.`}
        tabIndex={0}
        onPointerMove={(e) => {
          const i = Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left - PAD.left) / slot);
          setActive(i >= 0 && i < bars.length ? i : null);
        }}
        onPointerLeave={() => setActive(null)}
        onBlur={() => setActive(null)}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          const step = e.key === "ArrowLeft" ? -1 : 1;
          setActive((a) => Math.max(0, Math.min(bars.length - 1, (a ?? -1) + step)));
        }}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--grid)" strokeWidth={t === 0 ? 1.5 : 1} strokeOpacity={t === 0 ? 1 : 0.6} />
            <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-[var(--text-secondary)] text-[11px]">
              {money(t, true)}
            </text>
          </g>
        ))}
        {bars.map((b, i) => (
          <g key={b.month}>
            {active === i && <rect x={PAD.left + i * slot} y={PAD.top} width={slot} height={base - PAD.top} fill="var(--grid)" fillOpacity={0.35} />}
            {b.value > 0 && <path d={column(x(i), barW, y(b.value), base)} fill="var(--series-1)" />}
            <text x={x(i) + barW / 2} y={H - 8} textAnchor="middle" className="fill-[var(--text-secondary)] text-[11px]">
              {monthLabel(b.month)}
            </text>
          </g>
        ))}
      </svg>
      {active !== null && (
        <div
          className="pointer-events-none absolute top-8 rounded-md border border-[var(--grid)] bg-[var(--background)] px-2.5 py-1.5 text-xs shadow-sm"
          style={{
            left: `${((x(active) + barW / 2) / W) * 100}%`,
            transform: `translateX(${x(active) > W * 0.6 ? "calc(-100% - 10px)" : "10px"})`,
          }}
          role="status"
        >
          <div className="mb-0.5 text-[var(--text-secondary)]">{monthLabel(bars[active].month, true)}</div>
          <div className="font-semibold">{money(bars[active].value)}</div>
          {bars[active].items.map((item) => (
            <div key={item.name} className="flex justify-between gap-3">
              <span className="text-[var(--text-secondary)]">{item.name}</span>
              <span>{money(item.value)}</span>
            </div>
          ))}
        </div>
      )}
    </figure>
  );
}
