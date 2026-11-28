import { connection } from "next/server";
import { LineChart } from "@/components/LineChart";
import { TypeComparison } from "@/components/TypeComparison";
import { loadTypeHistory } from "@/lib/history/load-history";
import { pct, pnlClass } from "@/lib/format";
import { cumulativeOnDates } from "@/lib/benchmark/benchmark";
import { loadBenchmarks } from "@/lib/benchmark/load";
import { loadYearToDate } from "@/lib/flex/load-flex";
import { deepestFall, drawdowns } from "@/lib/risk/drawdown";
import { loadAllocation, loadPerformance, type Analytic } from "@/lib/portfolio/load-analytics";

const monthLabel = (ym: string) =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("nl-BE", { timeZone: "UTC", month: "short", year: "2-digit" });

function Freshness({ data }: { data: Exclude<Analytic<unknown>, "offline" | null> }) {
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
  if (data === "offline") return <p className="rounded-lg border border-dashed border-current/20 p-4 text-sm opacity-60">Needs the Gateway Session. See the banner above.</p>;
  if (data === null) return <Unavailable what="Performance" />;
  const perf = data.value;
  if (perf === null) return null;

  const benchmarks = await loadBenchmarks();
  const dates = perf.points.map((p) => p.date);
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
      <div className="space-y-8">
        <LineChart
          title={`Cumulative return (${perf.method}) compared with the market`}
          series={[
            { name: "Your Account", points: perf.points.map((p) => ({ date: p.date, value: p.cumulativeReturn })) },
            ...benchmarks.map((b) => ({ name: b.name, points: cumulativeOnDates(b.closes, dates) })),
          ]}
          format={{ kind: "percent" }}
          zeroLine
        />
        <p className="-mt-6 text-xs opacity-60">
          {benchmarks.length > 0
            ? "Indexes are accumulating EUR-listed ETFs (IWDA on Euronext Amsterdam, SXR8 on Xetra), so their price includes reinvested dividends."
            : "Index prices are not available right now; showing your Account only."}
        </p>
        <LineChart
          title="Account value (includes deposits)"
          series={[{ name: "Account value", points: perf.points.map((p) => ({ date: p.date, value: p.accountValue })) }]}
          format={{ kind: "money", currency: perf.baseCurrency }}
        />
      </div>
      <DrawdownChart
        series={[
          { name: "Your Account", points: perf.points.map((p) => ({ date: p.date, value: p.cumulativeReturn })) },
          // MSCI World only: two lines read more clearly than three in a drawdown chart.
          ...benchmarks.slice(0, 1).map((b) => ({ name: b.name, points: cumulativeOnDates(b.closes, dates) })),
        ]}
      />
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

const shortDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("nl-BE", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });

/** How far below its previous high the Account was each day, next to a Benchmark. */
function DrawdownChart({ series }: { series: { name: string; points: { date: string; value: number }[] }[] }) {
  const usable = series.filter((s) => s.points.length > 1);
  if (usable.length === 0) return null;
  const fall = deepestFall(usable[0].points);
  return (
    <section className="mt-8">
      <h3 className="mb-1 text-base font-semibold">Drawdown</h3>
      <p className="mb-3 text-sm opacity-80">
        {fall === null ? (
          "Your Account never fell below a previous high in this period."
        ) : (
          <>
            Deepest fall: <strong>{pct(fall.depth, 1)}</strong>, from {shortDate(fall.peakDate)} to {shortDate(fall.troughDate)}.{" "}
            {fall.recoveredDate ? `Back at the previous high on ${shortDate(fall.recoveredDate)}.` : "Not yet back at the previous high."}
          </>
        )}
      </p>
      <LineChart
        title="How far below its previous high, each day"
        series={usable.map((s) => ({ name: s.name, points: drawdowns(s.points) }))}
        format={{ kind: "percent" }}
        zeroLine
      />
    </section>
  );
}

export async function AllocationSection() {
  await connection();
  const data = await loadAllocation();
  if (data === "offline") return null;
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

export async function YearToDateSection() {
  await connection();
  const result = await loadYearToDate();

  if (result.state === "not-configured") {
    return (
      <section>
        <h2 className="mb-3 text-lg font-semibold">This year</h2>
        <p className="rounded-lg border border-dashed border-current/20 p-4 text-sm opacity-60">
          Realized P&amp;L and dividends need an IBKR Flex Query. Follow docs/flex-setup.md, then restart the app.
        </p>
      </section>
    );
  }
  if (result.state === "error") {
    return (
      <section>
        <h2 className="mb-3 text-lg font-semibold">This year</h2>
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
          <p className="font-semibold">The Flex report could not be loaded</p>
          <p className="mt-1">{result.message} Retrying in 10 minutes.</p>
        </div>
      </section>
    );
  }

  const { ytd } = result;
  const eur = (v: number) =>
    new Intl.NumberFormat("nl-BE", { style: "currency", currency: "EUR", signDisplay: "exceptZero" }).format(v);
  const date = (iso: string) =>
    new Date(`${iso}T00:00:00Z`).toLocaleDateString("nl-BE", { timeZone: "UTC", day: "numeric", month: "short" });

  return (
    <section>
      <h2 className="mb-3 flex flex-wrap items-baseline gap-x-3 text-lg font-semibold">
        This year
        <span className="text-sm font-normal opacity-50">
          {date(ytd.from)} to {date(ytd.to)} · from IBKR Flex ·{" "}
          {result.fetchedAt.toLocaleTimeString("nl-BE", { hour: "2-digit", minute: "2-digit" })}
          {result.stale && " · refresh failed, showing last copy"}
        </span>
      </h2>
      <div className="mb-4 grid grid-cols-2 gap-4 md:grid-cols-4">
        {[
          { label: "Realized P&L", value: ytd.realized.totalBase },
          { label: "Dividends (gross)", value: ytd.dividends.grossBase },
          { label: "Withholding tax", value: ytd.dividends.withholdingBase },
          { label: "Dividends (net)", value: ytd.dividends.netBase },
        ].map((t) => (
          <div key={t.label} className="rounded-lg border border-current/10 p-4">
            <div className="text-xs uppercase tracking-wide opacity-60">{t.label}</div>
            <div className={`mt-1 text-xl font-semibold ${pnlClass(t.value)}`}>{eur(t.value)}</div>
          </div>
        ))}
      </div>
      <div className="grid gap-6 md:grid-cols-2">
        <YtdTable
          title="Realized per underlying (option legs combined)"
          empty="No closed positions this year."
          head={["Underlying", "Trades", "Realized EUR"]}
          rows={ytd.realized.bySymbol.map((r) => [r.symbol, String(r.trades), r.realizedBase] as const)}
          format={eur}
        />
        <YtdTable
          title="Dividends per instrument"
          empty="No dividends this year."
          head={["Instrument", "Withheld EUR", "Net EUR"]}
          rows={ytd.dividends.bySymbol.map((d) => [d.symbol, eur(d.withholdingBase), d.netBase] as const)}
          format={eur}
        />
      </div>
    </section>
  );
}

function YtdTable({
  title,
  empty,
  head,
  rows,
  format,
}: {
  title: string;
  empty: string;
  head: string[];
  rows: (readonly [string, string, number])[];
  format: (v: number) => string;
}) {
  return (
    <div>
      <h3 className="mb-2 text-sm font-medium">{title}</h3>
      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-current/20 p-4 text-sm opacity-60">{empty}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-current/10">
          <table className="w-full text-sm">
            <thead className="text-xs uppercase tracking-wide opacity-60">
              <tr>
                {head.map((h, i) => (
                  <th key={h} className={`px-3 py-2 font-medium ${i === 0 ? "text-left" : "text-right"}`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-current/10">
              {rows.map(([name, middle, value]) => (
                <tr key={name}>
                  <td className="px-3 py-2">{name}</td>
                  <td className="px-3 py-2 text-right">{middle}</td>
                  <td className={`px-3 py-2 text-right ${pnlClass(value)}`}>{format(value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** Performance tab: cumulative P&L per Instrument Type, from the Flex history. */
export async function TypeComparisonSection() {
  await connection();
  const history = await loadTypeHistory();
  const box = "rounded-lg border border-dashed border-current/20 p-4 text-sm opacity-60";
  if (history.state === "not-configured") return <p className={box}>Set up Flex (docs/flex-setup.md) to compare types.</p>;
  if (history.state === "error") return <p className={box}>The history is not available: {history.message}</p>;

  const { pending, error } = history.backfill;
  return (
    <section>
      <h2 className="mb-3 flex flex-wrap items-baseline gap-x-3 text-lg font-semibold">
        P&amp;L per type
        <span className="text-xs font-normal opacity-60">
          Flex data of {history.fetchedAt.toLocaleString("nl-BE")}
          {history.stale && " (refresh failed, showing the last report)"}
        </span>
      </h2>
      {pending.length > 0 && (
        <p className="mb-3 text-xs opacity-60">
          {error
            ? `Fetching earlier years failed (${error}); it will be retried.`
            : `Fetching earlier years from IBKR (${pending.join(", ")}); they appear here when ready.`}
        </p>
      )}
      <TypeComparison days={history.days} today={new Date().toISOString().slice(0, 10)} baseCurrency="EUR" />
    </section>
  );
}
