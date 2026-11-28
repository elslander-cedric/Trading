import { connection } from "next/server";
import { LineChart } from "@/components/LineChart";
import { pnlClass } from "@/lib/format";
import { loadAllocation, loadPerformance, type Analytic } from "@/lib/portfolio/load-analytics";

const pct = (v: number, digits = 1, signed = false) =>
  new Intl.NumberFormat("nl-BE", {
    style: "percent",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    signDisplay: signed ? "exceptZero" : "auto",
  }).format(v);

const monthLabel = (ym: string) =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("nl-BE", { timeZone: "UTC", month: "short", year: "2-digit" });

function Freshness({ data }: { data: NonNullable<Analytic<unknown>> }) {
  return (
    <span className="text-sm font-normal opacity-50">
      from IBKR PortfolioAnalyst · {data.fetchedAt.toLocaleTimeString("nl-BE", { hour: "2-digit", minute: "2-digit" })}
      {data.stale && " · refresh failed, showing last copy"}
    </span>
  );
}

function Unavailable({ what }: { what: string }) {
  return (
    <p className="rounded-lg border border-dashed border-current/20 p-4 text-sm opacity-60">
      {what} is not available right now. IBKR allows this request once every 15 minutes; it will appear on a later refresh.
    </p>
  );
}

export async function PerformanceSection() {
  await connection();
  const data = await loadPerformance();
  if (data === null) return <Unavailable what="Performance" />;
  const perf = data.value;
  if (perf === null) return null;

  const methodName = perf.method === "TWR" ? "time-weighted" : perf.method === "MWR" ? "money-weighted" : perf.method;
  return (
    <section>
      <h2 className="mb-3 flex flex-wrap items-baseline gap-x-3 text-lg font-semibold">
        Performance, last 12 months <Freshness data={data} />
      </h2>
      <div className="mb-4 flex flex-wrap items-baseline gap-x-3">
        <span className={`text-3xl font-semibold ${pnlClass(perf.totalReturn)}`}>{pct(perf.totalReturn, 2, true)}</span>
        <span className="text-sm opacity-60">{methodName} return: deposits and withdrawals don&apos;t count as gains or losses</span>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <LineChart
          title={`Cumulative return (${perf.method})`}
          points={perf.points.map((p) => ({ date: p.date, value: p.cumulativeReturn }))}
          format={{ kind: "percent" }}
          zeroLine
        />
        <LineChart
          title="Account value (includes deposits)"
          points={perf.points.map((p) => ({ date: p.date, value: p.accountValue }))}
          format={{ kind: "money", currency: perf.baseCurrency }}
        />
      </div>
      {perf.monthly.length > 0 && (
        <div className="mt-4 overflow-x-auto rounded-lg border border-current/10">
          <table className="w-full text-sm">
            <caption className="sr-only">Monthly {methodName} returns</caption>
            <thead className="text-xs uppercase tracking-wide opacity-60">
              <tr>
                {perf.monthly.map((m) => (
                  <th key={m.month} className="px-2 py-2 text-right font-medium">
                    {monthLabel(m.month)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                {perf.monthly.map((m) => (
                  <td key={m.month} className={`whitespace-nowrap px-2 py-2 text-right ${pnlClass(m.return)}`}>
                    {pct(m.return, 1, true)}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export async function AllocationSection() {
  await connection();
  const data = await loadAllocation();
  if (data === null) return <Unavailable what="Allocation" />;

  return (
    <section>
      <h2 className="mb-3 flex flex-wrap items-baseline gap-x-3 text-lg font-semibold">
        Allocation <Freshness data={data} />
      </h2>
      <p className="mb-3 text-sm opacity-60">
        By region or country is left out: IBKR classifies funds by where they are domiciled, not what they hold.
      </p>
      <div className="grid gap-6 md:grid-cols-2">
        {data.value.map((dim) => (
          <div key={dim.dimension}>
            <h3 className="mb-2 text-sm font-medium">{dim.dimension}</h3>
            <ul className="space-y-2">
              {dim.slices.map((s) => (
                <li key={s.name}>
                  <div className="flex justify-between gap-2 text-sm">
                    <span>{s.name}</span>
                    <span className="text-[var(--text-secondary)]">{pct(s.weight)}</span>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-[var(--grid)]/50">
                    <div className="h-2 rounded-full bg-[var(--series-1)]" style={{ width: `${Math.max(s.weight * 100, 0.5)}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
