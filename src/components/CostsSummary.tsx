"use client";

import { useMemo, useState } from "react";
import { LineChart } from "./LineChart";
import { PeriodPicker } from "./PeriodPicker";
import { COST_KINDS, COST_LABEL, summarizeCosts, type DayCosts } from "@/lib/costs/costs";
import { periods } from "@/lib/history/periods";
import { money, pct } from "@/lib/format";

/** Costs & charges over a chosen period: totals, a cumulative chart, a table per month or year, and commissions split two ways. */

const LABEL: Record<string, string> = { ETF: "ETFs", Stock: "Stocks", Option: "Options", CFD: "CFDs", Other: "Other" };

const monthLabel = (ym: string) =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("nl-BE", { timeZone: "UTC", month: "short", year: "numeric" });

export function CostsSummary({ days, today, baseCurrency }: { days: DayCosts[]; today: string; baseCurrency: string }) {
  const options = useMemo(() => periods(days.map((d) => d.date), today), [days, today]);
  const [periodId, setPeriodId] = useState("ytd");
  const period = options.find((p) => p.id === periodId) ?? options[0];
  const s = useMemo(() => summarizeCosts(days, period.from, period.to), [days, period]);
  const eur = (v: number) => money(v, baseCurrency);
  /** Costs are often a small fraction of traded value, so small shares get a third decimal. */
  const share = (v: number | null) => (v === null ? "–" : pct(v, Math.abs(v) < 0.001 ? 3 : 2));
  const kinds = COST_KINDS.filter((k) => Math.abs(s.byKind[k]) >= 0.005);

  return (
    <div className="space-y-4">
      <PeriodPicker options={options} value={period.id} onChange={setPeriodId} />

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {[
          { label: "Total costs", value: eur(s.total) },
          { label: "Of traded value", value: share(s.ofTradedValue), note: `${eur(s.tradedValue)} traded` },
          { label: "Of average account value", value: share(s.ofAverageNav), note: `${eur(s.averageNav)} on average` },
          { label: "Commissions", value: eur(s.byKind.commissions + s.byKind.exchangeFees) },
        ].map((t) => (
          <div key={t.label} className="rounded-lg border border-current/10 p-4">
            <div className="text-xs uppercase tracking-wide opacity-60">{t.label}</div>
            <div className="mt-1 text-xl font-semibold">{t.value}</div>
            {t.note && <div className="mt-1 text-xs opacity-60">{t.note}</div>}
          </div>
        ))}
      </div>

      {s.lines.length === 0 ? (
        <p className="rounded-lg border border-dashed border-current/20 p-4 text-sm opacity-60">No costs in this period.</p>
      ) : (
        <LineChart title={`Cumulative costs, ${period.label}`} series={s.lines} format={{ kind: "money", currency: baseCurrency }} />
      )}

      {s.buckets.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-current/10">
          <table className="w-full text-sm">
            <caption className="sr-only">Costs per {s.bucketUnit}, {period.label}</caption>
            <thead className="text-xs uppercase tracking-wide opacity-60">
              <tr>
                <th className="px-3 py-2 text-left font-medium">{s.bucketUnit === "year" ? "Year" : "Month"}</th>
                {kinds.map((k) => (
                  <th key={k} className="px-3 py-2 text-right font-medium">
                    {COST_LABEL[k]}
                  </th>
                ))}
                <th className="px-3 py-2 text-right font-medium">Total</th>
                <th className="px-3 py-2 text-right font-medium">Of traded</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-current/10">
              {s.buckets.map((b) => (
                <tr key={b.label}>
                  <td className="whitespace-nowrap px-3 py-2">{s.bucketUnit === "year" ? b.label : monthLabel(b.label)}</td>
                  {kinds.map((k) => (
                    <td key={k} className="px-3 py-2 text-right">
                      {eur(b.byKind[k])}
                    </td>
                  ))}
                  <td className="px-3 py-2 text-right font-medium">{eur(b.total)}</td>
                  <td className="px-3 py-2 text-right opacity-70">{share(b.tradedValue > 0 ? b.total / b.tradedValue : null)}</td>
                </tr>
              ))}
              <tr className="font-semibold">
                <td className="px-3 py-2">{period.label}</td>
                {kinds.map((k) => (
                  <td key={k} className="px-3 py-2 text-right">
                    {eur(s.byKind[k])}
                  </td>
                ))}
                <td className="px-3 py-2 text-right">{eur(s.total)}</td>
                <td className="px-3 py-2 text-right">{share(s.ofTradedValue)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        <SplitTable title="Commissions per type" head="Type" rows={s.commissionsByGroup.map((r) => ({ name: LABEL[r.name] ?? r.name, amount: r.amount }))} format={eur} />
        <SplitTable title="Commissions per currency charged" head="Currency" rows={s.commissionsByCurrency} format={eur} />
      </div>

      <p className="text-xs opacity-60">
        Costs are in {baseCurrency}, converted at each day&apos;s rate; refunds lower them. Commissions include commission adjustments.{" "}
        {s.coverage.feesUnbundled
          ? "Exchange and regulatory fees come from Flex's Commission Details."
          : "Exchange and regulatory fees are included in Commissions: the Flex report has no Commission Details to split them out."}{" "}
        {s.coverage.taxesReported
          ? "Transaction taxes are the taxes IBKR charged on trades, such as the TOB; none shows when IBKR did not collect it."
          : "Transaction taxes (TOB) are not in this period's Flex data, so they show as zero."}{" "}
        Currency conversion is the commission on conversions, not the spread. Traded value is quantity × price, a CFD&apos;s full
        exposure and an Option&apos;s premium, without conversions. Average account value is the mean of each day&apos;s Net
        Liquidation Value. Interest received is income, not a cost, and CFD financing and stock borrow fees are not included.
      </p>
    </div>
  );
}

function SplitTable({
  title,
  head,
  rows,
  format,
}: {
  title: string;
  head: string;
  rows: { name: string; amount: number }[];
  format: (v: number) => string;
}) {
  return (
    <div>
      <h3 className="mb-2 text-sm font-medium">{title}</h3>
      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-current/20 p-4 text-sm opacity-60">No commissions in this period.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-current/10">
          <table className="w-full text-sm">
            <thead className="text-xs uppercase tracking-wide opacity-60">
              <tr>
                <th className="px-3 py-2 text-left font-medium">{head}</th>
                <th className="px-3 py-2 text-right font-medium">Commissions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-current/10">
              {rows.map((r) => (
                <tr key={r.name}>
                  <td className="px-3 py-2">{r.name}</td>
                  <td className="px-3 py-2 text-right">{format(r.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
