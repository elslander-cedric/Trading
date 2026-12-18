import { connection } from "next/server";
import { MonthBars } from "@/components/MonthBars";
import { money, num, pct } from "@/lib/format";
import { loadDividendProjection, type HoldingsSource } from "@/lib/income/load-projection";

const box = "rounded-lg border border-dashed border-current/20 p-4 text-sm opacity-60";

const date = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("nl-BE", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
const month = (ym: string, opts: Intl.DateTimeFormatOptions = { month: "short" }) =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("nl-BE", { timeZone: "UTC", ...opts });

/** Where today's holdings come from, and why not from IB Gateway when they don't. */
function SourceNote({ source }: { source: HoldingsSource }) {
  if (source.kind === "gateway") return null;
  const note = source.note;
  const why =
    note.state === "other-account"
      ? `IB Gateway is logged in to ${note.gatewayAccountId}, not ${note.flexAccountId}, the Account of the Flex history, so its Positions are not used.`
      : note.state === "unknown-account"
        ? "The Flex report names no account, so IB Gateway's Positions are not used."
        : `IB Gateway's Positions are not available (${note.reason}).`;
  const what =
    source.kind === "flex-open-positions"
      ? `The holdings are the Flex report's Open Positions on ${date(source.date)}.`
      : `The holdings are the Instruments in the Flex report on ${date(source.date)}. Flex gives their quantity and value only with the Open Positions section (docs/flex-setup.md), so each payment is repeated as last paid and there is no yield.`;
  return (
    <div className="mb-4 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
      <p className="font-semibold">Holdings from the Flex report, not IB Gateway</p>
      <p className="mt-1">
        {why} {what}
      </p>
    </div>
  );
}

/** Income tab: dividends expected over the next 12 months, estimated from past payments. */
export async function DividendProjectionSection() {
  await connection();
  const result = await loadDividendProjection();
  if (result.state === "not-configured") return <p className={box}>Set up Flex (docs/flex-setup.md) to project dividends.</p>;
  if (result.state === "error") return <p className={box}>The dividend history is not available: {result.message}</p>;

  const { projection: p, baseCurrency, source } = result;
  const { pending, error } = result.backfill;
  const lastPaymentBasis = p.instruments.some((i) => i.basis === "last-payment");

  return (
    <section>
      <h2 className="mb-3 flex flex-wrap items-baseline gap-x-3 text-lg font-semibold">
        Projected dividends, next 12 months
        <span className="text-sm font-normal opacity-50">
          {month(p.window.from, { month: "long", year: "numeric" })} to {month(p.window.to, { month: "long", year: "numeric" })} · estimate from past
          payments in the Flex history
          {result.flexAccountId && ` of ${result.flexAccountId}`}
          {source.kind === "gateway" && " · holdings from IB Gateway"}
          {result.stale && " · refresh failed, showing the last report"}
        </span>
      </h2>
      <p className="mb-4 text-sm opacity-80">
        <strong>An estimate, not a forecast.</strong> IBKR publishes no projection. Each held Instrument is assumed to keep paying at the rhythm and
        the last per-share amount of its past payments{result.historyFrom && ` (Flex history since ${date(result.historyFrom)})`}. Amounts are gross,
        before withholding tax; companies can change or skip a dividend at any time.
      </p>
      <SourceNote source={source} />
      {pending.length > 0 && (
        <p className="mb-3 text-xs opacity-60">
          {error
            ? `Fetching earlier years failed (${error}); it will be retried.`
            : `Fetching earlier years from IBKR (${pending.join(", ")}); frequencies may change when they are in.`}
        </p>
      )}

      {p.instruments.length === 0 ? (
        <p className={box}>
          No held Instrument paid a dividend in the Flex history recently, so there is nothing to project.
          {p.nonPayers.length > 0 && ` Held without dividends: ${p.nonPayers.join(", ")} (accumulating funds pay none).`}
        </p>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-baseline gap-x-3">
            <span className="text-3xl font-semibold">{money(p.totalBase, baseCurrency)}</span>
            <span className="text-sm opacity-60">expected over the next 12 months, gross, from {p.instruments.length} Instrument(s)</span>
          </div>
          <MonthBars
            title={`Expected dividends per month (${baseCurrency}, estimate)`}
            currency={baseCurrency}
            bars={p.months.map((m) => ({ month: m.month, value: m.totalBase, items: m.items.map((i) => ({ name: i.symbol, value: i.base })) }))}
          />
          <div className="mt-4 overflow-x-auto rounded-lg border border-current/10">
            <table className="w-full text-sm">
              <caption className="sr-only">Projected dividends per Instrument</caption>
              <thead className="text-xs uppercase tracking-wide opacity-60">
                <tr>
                  {["Instrument", "Frequency", "Last paid", "Last per share", "Expected in", "12 months", `12 months ${baseCurrency}`, "Yield"].map((h, i) => (
                    <th key={h} className={`px-3 py-2 font-medium ${i < 2 || i === 4 ? "text-left" : "text-right"}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-current/10">
                {p.instruments.map((i) => (
                  <tr key={i.key}>
                    <td className="px-3 py-2">{i.symbol}</td>
                    <td className="px-3 py-2">
                      {i.frequency.label}
                      <span className="opacity-60">
                        {i.frequency.guessed ? " (one payment seen)" : ` (${i.paymentsSeen} payments seen)`}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right">{date(i.last.date)}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right">
                      {i.last.perShare === null ? "—" : `${i.currency} ${num(i.last.perShare, 4)}`}
                    </td>
                    <td className="px-3 py-2">{i.months.map((m) => month(m)).join(", ")}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right">
                      {money(i.income, i.currency)}
                      {i.basis === "last-payment" && <span className="opacity-60">*</span>}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right">{i.incomeBase === null ? "—" : money(i.incomeBase, baseCurrency)}</td>
                    <td className="px-3 py-2 text-right">{i.yield === null ? "—" : pct(i.yield, 2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-2 space-y-1 text-xs opacity-60">
            <p>
              12 months: the last per-share amount × today&apos;s quantity, for each payment expected in the window. Yield: that income over the
              Position&apos;s current value.
            </p>
            {lastPaymentBasis && <p>* Last payment repeated as it was: the per-share amount or today&apos;s quantity is not known.</p>}
            {p.nonPayers.length > 0 && <p>Held without dividends in the history: {p.nonPayers.join(", ")}.</p>}
          </div>
        </>
      )}
      {p.stopped.length > 0 && (
        <p className="mt-1 text-xs opacity-60">
          Not projected, last payment longer ago than its rhythm allows:{" "}
          {p.stopped.map((s) => `${s.symbol} (${s.frequency.label.toLowerCase()}, last ${date(s.lastDate)})`).join(", ")}.
        </p>
      )}
      {p.missingRates.length > 0 && (
        <p className="mt-1 text-xs opacity-60">No exchange rate for {p.missingRates.join(", ")}; left out of the {baseCurrency} totals.</p>
      )}
    </section>
  );
}
