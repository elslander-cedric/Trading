import { connection } from "next/server";
import { LineChart } from "@/components/LineChart";
import { TypeComparison } from "@/components/TypeComparison";
import { loadTypeHistory } from "@/lib/history/load-history";
import { pct, pnlClass } from "@/lib/format";
import { cumulativeOnDates } from "@/lib/benchmark/benchmark";
import { loadBenchmarks } from "@/lib/benchmark/load";
import { loadYearToDate } from "@/lib/flex/load-flex";
import { deepestFall, drawdowns } from "@/lib/risk/drawdown";
import { loadAllocation, loadPerformance, type LiveValue } from "@/lib/portfolio/load-analytics";

const monthLabel = (ym: string) =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("nl-BE", { timeZone: "UTC", month: "short", year: "2-digit" });

const box = "rounded-lg border border-dashed border-current/20 p-4 text-sm opacity-60";

/** Why today's live value is or isn't part of the returns. Null when there is nothing to say. */
function LiveNote({ live }: { live: LiveValue }) {
  switch (live.state) {
    case "added":
    case "not-needed":
      return null;
    case "other-account":
      return (
        <div className="mb-4 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
          <p className="font-semibold">IB Gateway is logged in to another account</p>
          <p className="mt-1">
            The history is the Flex report of {live.flexAccountId}; IB Gateway is logged in to {live.gatewayAccountId}. Today&apos;s
            value is not added, so the returns end at the last Flex day. Log IB Gateway in to {live.flexAccountId} to include today.
          </p>
        </div>
      );
    case "unknown-account":
      return <p className="mb-4 text-xs opacity-60">The Flex report names no account, so today&apos;s value from IB Gateway is not added.</p>;
    case "unavailable":
      return <p className="mb-4 text-xs opacity-60">Today&apos;s value is not added ({live.reason}); the returns end at the last Flex day.</p>;
  }
}

export async function PerformanceSection() {
  await connection();
  const result = await loadPerformance();
  if (result.state === "not-configured") return <p className={box}>Set up Flex (docs/flex-setup.md) to see the Account&apos;s returns.</p>;
  if (result.state === "error") return <p className={box}>The history is not available: {result.message}</p>;
  const perf = result.performance;
  const { pending, error } = result.backfill;
  const backfillNote =
    pending.length > 0 &&
    (error
      ? `Fetching earlier years failed (${error}); it will be retried.`
      : `Fetching earlier years from IBKR (${pending.join(", ")}); the period fills in when they are ready.`);
  if (perf === null) return <p className={box}>The Flex history has no day in the last 12 months yet. {backfillNote}</p>;

  const benchmarks = await loadBenchmarks();
  const dates = perf.points.map((p) => p.date);
  const accountReturns = perf.points.map((p) => ({ date: p.date, value: p.cumulativeReturn }));
  return (
    <section>
      <h2 className="mb-3 flex flex-wrap items-baseline gap-x-3 text-lg font-semibold">
        Performance, last 12 months
        <span className="text-sm font-normal opacity-50">
          {shortDate(perf.from)} to {shortDate(perf.to)} · Flex history of the live Account
          {result.flexAccountId && ` ${result.flexAccountId}`}, {result.fetchedAt.toLocaleString("nl-BE")}
          {result.live.state === "added" && " · today from IB Gateway"}
          {result.stale && " · refresh failed, showing the last report"}
        </span>
      </h2>
      <LiveNote live={result.live} />
      {(backfillNote || perf.from > result.periodStart) && (
        <p className="mb-3 text-xs opacity-60">{backfillNote || `The history starts on ${shortDate(perf.from)}.`}</p>
      )}
      <div className="mb-4 flex flex-wrap items-baseline gap-x-8 gap-y-2">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <span className={`text-3xl font-semibold ${pnlClass(perf.timeWeighted)}`}>{pct(perf.timeWeighted, 2, true)}</span>
          <span className="text-sm opacity-60">Time-weighted Return: deposits and withdrawals don&apos;t count as gains or losses</span>
        </div>
        {perf.moneyWeighted !== null && (
          <div className="flex flex-wrap items-baseline gap-x-3">
            <span className={`text-xl font-semibold ${pnlClass(perf.moneyWeighted)}`}>{pct(perf.moneyWeighted, 2, true)}</span>
            <span className="text-sm opacity-60">Money-weighted Return: what the money actually earned, given when it came in</span>
          </div>
        )}
      </div>
      <div className="space-y-8">
        <LineChart
          title="Cumulative Time-weighted Return compared with the market"
          series={[
            { name: "Your Account", points: accountReturns },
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
          { name: "Your Account", points: accountReturns },
          // MSCI World only: two lines read more clearly than three in a drawdown chart.
          ...benchmarks.slice(0, 1).map((b) => ({ name: b.name, points: cumulativeOnDates(b.closes, dates) })),
        ]}
      />
      {perf.monthly.length > 0 && (
        <div className="mt-4 overflow-x-auto rounded-lg border border-current/10">
          <table className="w-full text-sm">
            <caption className="sr-only">Monthly Time-weighted Returns</caption>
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
  const result = await loadAllocation();
  // The Overview's banner already says when the backend is down.
  if (result.state === "backend-down") return null;
  if (result.state === "unavailable") return <p className={box}>Allocation is not available right now: {result.reason}</p>;

  return (
    <section>
      <h2 className="mb-3 flex flex-wrap items-baseline gap-x-3 text-lg font-semibold">
        Allocation
        <span className="text-sm font-normal opacity-50">
          {result.accountId} from IB Gateway · {result.loadedAt.toLocaleTimeString("nl-BE", { hour: "2-digit", minute: "2-digit" })}
        </span>
      </h2>
      <p className="mb-3 text-sm opacity-60">
        Sector is IBKR&apos;s industry for each contract. By region or country is left out: IBKR gives no company country, and
        classifies funds by where they are domiciled, not what they hold.
        {result.sectorNote && ` ${result.sectorNote}`}
      </p>
      <div className="grid gap-6 md:grid-cols-3">
        {result.allocation.map((dim) => (
          <div key={dim.dimension}>
            <h3 className="mb-2 text-sm font-medium">{dim.dimension}</h3>
            <ul className="space-y-2">
              {dim.slices.map((s) => (
                <li key={s.name}>
                  <div className="flex justify-between gap-2 text-sm">
                    <span>{s.name}</span>
                    <span className={s.weight < 0 ? pnlClass(s.weight) : "text-[var(--text-secondary)]"}>{pct(s.weight)}</span>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-[var(--grid)]/50">
                    <div className="h-2 rounded-full bg-[var(--series-1)]" style={{ width: `${Math.min(Math.max(Math.abs(s.weight) * 100, 0.5), 100)}%` }} />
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
