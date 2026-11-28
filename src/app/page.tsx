import { connection } from "next/server";
import { Suspense } from "react";
import { AutoRefresh } from "@/components/AutoRefresh";
import { AllocationSection, PerformanceSection, YearToDateSection } from "./AnalyticsSections";
import { LayoutPrototype } from "./_prototype-layout/LayoutPrototype";
import { gatewayLoginUrl } from "@/lib/ibkr/gateway";
import { money, num, pnlClass, signedMoney } from "@/lib/format";
import { loadPortfolio } from "@/lib/portfolio/load";
import type { Portfolio, Position } from "@/lib/portfolio/model";

const REFRESH_SECONDS = 15;

export default function Page({ searchParams }: PageProps<"/">) {
  return (
    <main className="mx-auto w-full max-w-6xl px-6 py-8">
      <header className="mb-6 flex items-baseline justify-between gap-4">
        <h1 className="text-2xl font-semibold">Portfolio</h1>
        <span className="rounded-full border border-current/20 px-3 py-1 text-xs font-medium uppercase tracking-wide opacity-70">
          Read-only
        </span>
      </header>
      <Suspense fallback={<p className="opacity-60">Loading the Account…</p>}>
        <Body searchParams={searchParams} />
      </Suspense>
      <AutoRefresh seconds={REFRESH_SECONDS} />
    </main>
  );
}

// PROTOTYPE: ?variant= swaps in a layout prototype and ?bench= a benchmark prototype. Remove when decided.
async function Body({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  const params = await searchParams;
  const variant = typeof params.variant === "string" ? params.variant : null;
  const bench = typeof params.bench === "string" ? params.bench : null;
  if (variant) return <LayoutPrototype variant={variant} />;
  return <DefaultBody bench={bench} />;
}

function DefaultBody({ bench }: { bench: string | null }) {
  return (
    <>
      <Suspense fallback={<p className="opacity-60">Loading the Account…</p>}>
        <PortfolioSection />
      </Suspense>
      <div className="mt-10 space-y-10">
        <Suspense fallback={<p className="opacity-60">Loading performance…</p>}>
          <PerformanceSection bench={bench} />
        </Suspense>
        <Suspense fallback={<p className="opacity-60">Loading this year&apos;s Flex report…</p>}>
          <YearToDateSection />
        </Suspense>
        <Suspense fallback={<p className="opacity-60">Loading allocation…</p>}>
          <AllocationSection />
        </Suspense>
      </div>
    </>
  );
}

async function PortfolioSection() {
  await connection();
  const result = await loadPortfolio();

  if (result.state === "gateway-down") {
    return (
      <Banner tone="error" title="The IBKR gateway is not running">
        Start it from the project folder with <code>cd gateway &amp;&amp; bin/run.sh root/conf.yaml</code>, then log in.
      </Banner>
    );
  }
  if (result.state === "logged-out") {
    return (
      <Banner tone="warn" title="The Gateway Session is not logged in">
        Log in at{" "}
        <a className="underline" href={gatewayLoginUrl} target="_blank" rel="noreferrer">
          {gatewayLoginUrl}
        </a>{" "}
        with your LYNX account and approve 2FA. This page picks it up automatically.
      </Banner>
    );
  }

  const { portfolio: p, loadedAt } = result;
  const stocks = p.positions.filter((x) => x.kind !== "option");
  const options = p.positions.filter((x) => x.kind === "option");
  const anyPriorClose = p.positions.some((x) => x.priceIsPriorClose);

  return (
    <div className="space-y-8">
      <p className="text-sm opacity-60">
        Account …{p.accountId.slice(-3)} · updated {loadedAt.toLocaleTimeString("nl-BE")} · refreshes every{" "}
        {REFRESH_SECONDS}s
        {anyPriorClose && " · market closed: prices are the last close"}
      </p>

      <Totals portfolio={p} />

      <Section title="Stocks and ETFs" count={stocks.length}>
        {stocks.length === 0 ? <Empty>No Stock or ETF Positions.</Empty> : <StockTable rows={stocks} base={p.baseCurrency} />}
      </Section>

      <Section title="Options" count={options.length}>
        {options.length === 0 ? <Empty>No Option Positions.</Empty> : <OptionTable rows={options} base={p.baseCurrency} />}
      </Section>

      <div className="grid gap-8 md:grid-cols-2">
        <Section title="Cash" count={p.cash.length}>
          <Table head={["Currency", "Balance", `In ${p.baseCurrency}`]}>
            {p.cash.map((c) => (
              <tr key={c.currency}>
                <Td>{c.currency}</Td>
                <Td num>{money(c.balance, c.currency)}</Td>
                <Td num>{money(c.baseValue, p.baseCurrency)}</Td>
              </tr>
            ))}
          </Table>
        </Section>

        <Section title="Open orders" count={p.openOrders.length}>
          {p.openOrders.length === 0 ? (
            <Empty>No open orders.</Empty>
          ) : (
            <Table head={["Instrument", "Side", "Qty", "Type", "Limit", "TIF", "Status"]}>
              {p.openOrders.map((o) => (
                <tr key={o.orderId}>
                  <Td>{o.symbol}</Td>
                  <Td>{o.side}</Td>
                  <Td num>
                    {o.filled > 0 ? `${o.filled}/` : ""}
                    {o.quantity}
                  </Td>
                  <Td>{o.type}</Td>
                  <Td num>{o.limitPrice === null ? "—" : num(o.limitPrice)}</Td>
                  <Td>{o.timeInForce ?? "—"}</Td>
                  <Td>{o.status}</Td>
                </tr>
              ))}
            </Table>
          )}
        </Section>
      </div>
    </div>
  );
}

function Totals({ portfolio: p }: { portfolio: Portfolio }) {
  const c = p.baseCurrency;
  const tiles = [
    { label: "Net liquidation value", value: money(p.totals.netLiquidation, c), cls: "" },
    {
      label: "Daily P&L",
      value: p.totals.dailyPnl === null ? "—" : signedMoney(p.totals.dailyPnl, c),
      cls: pnlClass(p.totals.dailyPnl),
    },
    { label: "Unrealized P&L", value: signedMoney(p.totals.unrealizedPnl, c), cls: pnlClass(p.totals.unrealizedPnl) },
    { label: "Cash", value: money(p.totals.cash, c), cls: "" },
  ];
  return (
    <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
      {tiles.map((t) => (
        <div key={t.label} className="rounded-lg border border-current/10 p-4">
          <div className="text-xs uppercase tracking-wide opacity-60">{t.label}</div>
          <div className={`mt-1 text-xl font-semibold ${t.cls}`}>{t.value}</div>
        </div>
      ))}
    </div>
  );
}

function StockTable({ rows, base }: { rows: Position[]; base: string }) {
  return (
    <Table head={["Instrument", "Qty", "Price", "Avg price", "Value", `Value ${base}`, "Daily P&L", `Unrealized ${base}`]}>
      {rows.map((r) => (
        <tr key={r.conid}>
          <Td>
            {r.symbol} <span className="text-xs opacity-50">{r.currency}</span>
          </Td>
          <Td num>{num(r.quantity, 0)}</Td>
          <Td num>{num(r.marketPrice)}</Td>
          <Td num>{num(r.averagePrice)}</Td>
          <Td num>{money(r.marketValue, r.currency)}</Td>
          <Td num>{money(r.baseMarketValue, base)}</Td>
          <Td num className={pnlClass(r.dailyPnl)}>{r.dailyPnl === null ? "—" : signedMoney(r.dailyPnl, r.currency)}</Td>
          <Td num className={pnlClass(r.baseUnrealizedPnl)}>{signedMoney(r.baseUnrealizedPnl, base)}</Td>
        </tr>
      ))}
    </Table>
  );
}

function OptionTable({ rows, base }: { rows: Position[]; base: string }) {
  const g = (v: number | null | undefined, d = 3) => (v === null || v === undefined ? "—" : num(v, d));
  return (
    <Table head={["Contract", "Qty", "Expiry", "Days", "Price", `Value ${base}`, "Delta", "Pos. delta", "Theta", "IV", `Unrealized ${base}`]}>
      {rows.map((r) => (
        <tr key={r.conid}>
          <Td>{r.symbol}</Td>
          <Td num>{num(r.quantity, 0)}</Td>
          <Td>{r.option?.expiry}</Td>
          <Td num className={r.option && r.option.daysToExpiry <= 7 ? "font-semibold text-amber-600" : ""}>
            {r.option?.daysToExpiry}
          </Td>
          <Td num>{num(r.marketPrice)}</Td>
          <Td num>{money(r.baseMarketValue, base)}</Td>
          <Td num>{g(r.option?.delta)}</Td>
          <Td num>{g(r.option?.positionDelta, 1)}</Td>
          <Td num>{g(r.option?.theta)}</Td>
          <Td num>{r.option?.impliedVolatility == null ? "—" : `${num(r.option.impliedVolatility, 1)}%`}</Td>
          <Td num className={pnlClass(r.baseUnrealizedPnl)}>{signedMoney(r.baseUnrealizedPnl, base)}</Td>
        </tr>
      ))}
    </Table>
  );
}

function Section({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 text-lg font-semibold">
        {title} <span className="text-sm font-normal opacity-50">{count}</span>
      </h2>
      {children}
    </section>
  );
}

function Table({ head, children }: { head: string[]; children: React.ReactNode }) {
  return (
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
        <tbody className="divide-y divide-current/10">{children}</tbody>
      </table>
    </div>
  );
}

function Td({ children, num: isNum, className = "" }: { children: React.ReactNode; num?: boolean; className?: string }) {
  return <td className={`whitespace-nowrap px-3 py-2 ${isNum ? "text-right" : ""} ${className}`}>{children}</td>;
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-lg border border-dashed border-current/20 p-4 text-sm opacity-60">{children}</p>;
}

function Banner({ tone, title, children }: { tone: "warn" | "error"; title: string; children: React.ReactNode }) {
  const color = tone === "error" ? "border-rose-500/40 bg-rose-500/10" : "border-amber-500/40 bg-amber-500/10";
  return (
    <div className={`rounded-lg border p-4 ${color}`}>
      <p className="font-semibold">{title}</p>
      <p className="mt-1 text-sm">{children}</p>
    </div>
  );
}
