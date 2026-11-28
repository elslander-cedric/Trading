"use client";

import { useMemo, useState } from "react";
import { LineChart } from "./LineChart";
import { cumulativeTypePnl, type DayTypePnl, type LineName } from "@/lib/history/type-pnl";
import { pnlClass, signedMoney } from "@/lib/format";

/** Cumulative Type P&L per Instrument Type, with a period selector. */

/** Fixed per type, so a type keeps its colour whichever types a period shows. */
const COLOR: Record<LineName, string> = {
  ETF: "var(--series-1)",
  Stock: "var(--series-2)",
  Option: "var(--series-3)",
  CFD: "var(--series-4)",
  Other: "var(--series-5)",
};
const LABEL: Record<LineName, string> = { ETF: "ETFs", Stock: "Stocks", Option: "Options", CFD: "CFDs", Other: "Other" };

const longDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("nl-BE", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });

type Period = { id: string; label: string; from: string; to: string };

function periods(days: DayTypePnl[], today: string): Period[] {
  const year = today.slice(0, 4);
  const yearAgo = `${Number(year) - 1}${today.slice(4)}`;
  const first = days[0]?.date ?? today;
  const years = [...new Set(days.map((d) => d.date.slice(0, 4)))].sort().reverse();
  return [
    { id: "ytd", label: "YTD", from: `${year}-01-01`, to: today },
    { id: "1y", label: "1Y", from: yearAgo, to: today },
    { id: "all", label: "All", from: first, to: today },
    ...years.filter((y) => y !== year).map((y) => ({ id: y, label: y, from: `${y}-01-01`, to: `${y}-12-31` })),
  ];
}

export function TypeComparison({ days, today, baseCurrency }: { days: DayTypePnl[]; today: string; baseCurrency: string }) {
  const options = useMemo(() => periods(days, today), [days, today]);
  const [periodId, setPeriodId] = useState("ytd");
  const period = options.find((p) => p.id === periodId) ?? options[0];
  const c = useMemo(() => cumulativeTypePnl(days, period.from, period.to), [days, period]);
  const money = (v: number) => signedMoney(v, baseCurrency);

  return (
    <div className="space-y-4">
      <div role="radiogroup" aria-label="Period" className="flex flex-wrap gap-1">
        {options.map((p) => (
          <button
            key={p.id}
            role="radio"
            aria-checked={p.id === period.id}
            onClick={() => setPeriodId(p.id)}
            className={`rounded-md border px-3 py-1 text-sm ${p.id === period.id ? "border-current font-semibold" : "border-current/15 opacity-70 hover:opacity-100"}`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {c.lines.length === 0 ? (
        <p className="rounded-lg border border-dashed border-current/20 p-4 text-sm opacity-60">No activity in this period.</p>
      ) : (
        <LineChart
          title={`Cumulative P&L per type, ${period.label}`}
          series={c.lines.map((l) => ({ name: LABEL[l.name], color: COLOR[l.name], points: l.points }))}
          format={{ kind: "money", currency: baseCurrency }}
          zeroLine
        />
      )}

      <div className="overflow-x-auto rounded-lg border border-current/10">
        <table className="w-full text-sm">
          <caption className="sr-only">P&amp;L per type, {period.label}</caption>
          <thead className="text-xs uppercase tracking-wide opacity-60">
            <tr>
              <th className="px-3 py-2 text-left font-medium">Type</th>
              <th className="px-3 py-2 text-right font-medium">P&amp;L {baseCurrency}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-current/10">
            {c.lines.map((l) => (
              <tr key={l.name}>
                <td className="px-3 py-2">
                  <span className="mr-2 inline-block h-0.5 w-4 rounded align-middle" style={{ background: COLOR[l.name] }} />
                  {LABEL[l.name]}
                </td>
                <td className={`px-3 py-2 text-right ${pnlClass(c.totals[l.name])}`}>{money(c.totals[l.name])}</td>
              </tr>
            ))}
            <tr className="font-semibold">
              <td className="px-3 py-2">Account</td>
              <td className={`px-3 py-2 text-right ${pnlClass(c.totals.total)}`}>{money(c.totals.total)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="text-xs opacity-60">
        Each type&apos;s P&amp;L is realized and unrealized gains, plus dividends net of withholding tax, minus commissions. Other is
        interest, fees and currency results, including the currency effect on Positions held in other currencies. The types and
        Other add up to the Account&apos;s change in value, with deposits and withdrawals
        {Math.abs(c.totals.deposits) >= 0.01 ? ` (${money(c.totals.deposits)} in this period)` : ""} left out.
        {days.length > 0 && ` The history starts on ${longDate(days[0].date)}, as far back as IBKR provides.`}
      </p>
    </div>
  );
}
