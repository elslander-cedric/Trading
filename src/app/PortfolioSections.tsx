import { connection } from "next/server";
import { Fragment } from "react";
import { NewIdeaButton } from "@/components/NewIdeaButton";
import { OptionChainButton } from "@/components/OptionChainButton";
import { OrderButton } from "@/components/OrderButton";
import { money, num, pct, pnlClass, signedMoney } from "@/lib/format";
import { marketDataSummary } from "@/lib/portfolio/from-backend";
import { loadPortfolioFromBackend, type BackendPortfolioResult } from "@/lib/portfolio/load-backend";
import type { Portfolio, Position } from "@/lib/portfolio/model";
import { splitByType, sumKnown, totals, type Split, type UnderlyingGroup } from "@/lib/portfolio/split";

/** Account status above the tabs: who and when, from IB Gateway. The line below it says why when it can't be read. */
export async function StatusLine({ refreshSeconds }: { refreshSeconds: number }) {
  await connection();
  const result = await loadPortfolioFromBackend();

  if (result.state === "backend-down") {
    return (
      <Banner tone="error" title="The trading backend is not running">
        Start it, with IB Gateway, from the project folder with <code>scripts/start.sh</code>. The Income tab works without it.
      </Banner>
    );
  }
  if (result.state === "unavailable") {
    return (
      <Banner tone="warn" title="IB Gateway could not provide the Account">
        {result.reason.replace(/\.$/, "")}. Check that IB Gateway is running and logged in; the line below shows its state. This page picks it up automatically.
      </Banner>
    );
  }

  const { portfolio: p, loadedAt } = result;
  const anyPriorClose = p.positions.some((x) => x.priceIsPriorClose);
  return (
    <p className="text-sm opacity-60">
      Account …{p.accountId.slice(-3)} · updated {loadedAt.toLocaleTimeString("nl-BE")} · refreshes every {refreshSeconds}s
      {anyPriorClose && " · market closed: prices are the last close"}
    </p>
  );
}

/** Overview tab: the Account totals, from IB Gateway. */
export async function TotalsSection() {
  await connection();
  const result = await loadPortfolioFromBackend();
  if (result.state !== "ok") return <NeedsIbGateway result={result} />;
  return (
    <div className="space-y-2">
      <Totals portfolio={result.portfolio} />
      <AccountTime result={result} />
    </div>
  );
}

/** Positions tab: the split view by Instrument Type, then cash and open orders, from IB Gateway. */
export async function PositionsSection() {
  await connection();
  const result = await loadPortfolioFromBackend();
  if (result.state !== "ok") return <NeedsIbGateway result={result} />;

  const p = result.portfolio;
  const split = splitByType(p, result.stockTypes);
  const base = p.baseCurrency;
  const marketData = marketDataSummary(p.positions);

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <TypeCards split={split} base={base} />
        <AccountTime result={result} />
        {marketData && <p className="text-sm opacity-60">{marketData}</p>}
      </div>

      <Section title="ETFs" count={split.etfs.length}>
        {split.etfs.length === 0 ? <Empty>No ETF Positions.</Empty> : <StockTable rows={split.etfs} base={base} label="ETFs" ideas />}
      </Section>

      <Section title="Stocks" count={split.stocks.length}>
        {split.stocks.length === 0 ? <Empty>No Stock Positions.</Empty> : <StockTable rows={split.stocks} base={base} label="Stocks" ideas />}
      </Section>

      <Section title="Options" count={split.summaries[2].count}>
        {split.options.length === 0 ? <Empty>No Option Positions.</Empty> : <OptionTable groups={split.options} base={base} />}
      </Section>

      {split.other.length > 0 && (
        <Section title="Other instruments" count={split.other.length}>
          <StockTable rows={split.other} base={base} label="Other" />
        </Section>
      )}

      <div className="grid gap-8 md:grid-cols-2">
        <Section title="Cash" count={p.cash.length}>
          <Table head={["Currency", "Balance", `In ${base}`]}>
            {p.cash.map((c) => (
              <tr key={c.currency}>
                <Td>{c.currency}</Td>
                <Td num>{money(c.balance, c.currency)}</Td>
                <Td num>{money(c.baseValue, base)}</Td>
              </tr>
            ))}
          </Table>
        </Section>

        <Section title="Open orders" count={p.openOrders.length}>
          {p.openOrdersUnknown ? (
            <Empty>IBKR did not list the open orders in time. They show again on the next refresh.</Empty>
          ) : p.openOrders.length === 0 ? (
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

const TYPE_LABEL = { ETF: "ETFs", Stock: "Stocks", Option: "Options" } as const;

function TypeCards({ split, base }: { split: Split; base: string }) {
  const daily = (v: number | null) => (v === null ? "—" : signedMoney(v, base));
  return (
    <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
      {split.summaries.map((t) => (
        <div key={t.type} className="rounded-lg border border-current/10 p-4">
          <div className="flex items-baseline justify-between text-xs uppercase tracking-wide opacity-60">
            <span>
              {TYPE_LABEL[t.type]} · {t.count}
            </span>
            <span>{pct(t.share)}</span>
          </div>
          <div className="mt-1 text-xl font-semibold">{money(t.value, base)}</div>
          <dl className="mt-2 grid grid-cols-2 gap-x-2 text-xs">
            <dt className="opacity-60">Daily</dt>
            <dd className={`text-right ${pnlClass(t.dailyPnl)}`}>{daily(t.dailyPnl)}</dd>
            <dt className="opacity-60">Unrealized</dt>
            <dd className={`text-right ${pnlClass(t.unrealizedPnl)}`}>{signedMoney(t.unrealizedPnl, base)}</dd>
          </dl>
        </div>
      ))}
      <div className="rounded-lg border border-current/10 p-4">
        <div className="flex items-baseline justify-between text-xs uppercase tracking-wide opacity-60">
          <span>Cash</span>
          <span>{pct(split.cash.share)}</span>
        </div>
        <div className="mt-1 text-xl font-semibold">{money(split.cash.value, base)}</div>
      </div>
    </div>
  );
}

function NeedsIbGateway({ result }: { result: Exclude<BackendPortfolioResult, { state: "ok" }> }) {
  if (result.state === "backend-down") {
    return <Empty>Needs the trading backend, which is not running. See the line under the Account status.</Empty>;
  }
  return <Empty>IB Gateway could not provide the Account: {result.reason}</Empty>;
}

function AccountTime({ result }: { result: Extract<BackendPortfolioResult, { state: "ok" }> }) {
  return (
    <p className="text-xs opacity-50">
      From IB Gateway · loaded {result.loadedAt.toLocaleTimeString("nl-BE")}
      {result.accountTime && ` · IBKR account values as of ${result.accountTime}`}
    </p>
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

function StockTable({ rows, base, label, ideas = false }: { rows: Position[]; base: string; label: string; ideas?: boolean }) {
  const t = totals(rows);
  return (
    <Table head={["Instrument", "Qty", "Price", "Avg price", "Value", `Value ${base}`, `Daily ${base}`, `Unrealized ${base}`]}>
      {rows.map((r) => (
        <tr key={r.conid}>
          <Td>
            {r.symbol} <span className="text-xs opacity-50">{r.currency}</span>
            {ideas && r.quantity > 0 && <NewIdeaButton conid={r.conid} symbol={r.symbol} />}
            {ideas && r.quantity > 0 && <OptionChainButton conid={r.conid} symbol={r.symbol} />}
            {ideas && r.quantity > 0 && <OrderButton conid={r.conid} symbol={r.symbol} />}
          </Td>
          <Td num>{num(r.quantity, 0)}</Td>
          <Td num>{num(r.marketPrice)}</Td>
          <Td num>{num(r.averagePrice)}</Td>
          <Td num>{money(r.marketValue, r.currency)}</Td>
          <Td num>{money(r.baseMarketValue, base)}</Td>
          <DailyCell value={r.baseDailyPnl} base={base} />
          <Td num className={pnlClass(r.baseUnrealizedPnl)}>{signedMoney(r.baseUnrealizedPnl, base)}</Td>
        </tr>
      ))}
      <tr className="font-semibold">
        <Td>Total {label}</Td>
        <Td num>{""}</Td>
        <Td num>{""}</Td>
        <Td num>{""}</Td>
        <Td num>{""}</Td>
        <Td num>{money(t.value, base)}</Td>
        <DailyCell value={t.dailyPnl} base={base} />
        <Td num className={pnlClass(t.unrealizedPnl)}>{signedMoney(t.unrealizedPnl, base)}</Td>
      </tr>
    </Table>
  );
}

function OptionTable({ groups, base }: { groups: UnderlyingGroup[]; base: string }) {
  const g = (v: number | null | undefined, d = 3) => (v === null || v === undefined ? "—" : num(v, d));
  const head = ["Contract", "Qty", "Expiry", "Days", "Price", `Value ${base}`, "Delta", "Pos. delta", "Theta", "IV", `Daily ${base}`, `Unrealized ${base}`];
  return (
    <Table head={head}>
      {groups.map((group) => (
        <Fragment key={group.underlying}>
          <tr className="bg-current/5 font-semibold">
            <Td>
              {group.underlying} <span className="text-xs font-normal opacity-50">{group.legs.length === 1 ? "1 Leg" : `${group.legs.length} Legs`}</span>
            </Td>
            <Td num>{""}</Td>
            <Td>{""}</Td>
            <Td num>{""}</Td>
            <Td num>{""}</Td>
            <Td num>{money(group.value, base)}</Td>
            <Td num>{""}</Td>
            <Td num>{g(sumKnown(group.legs.map((l) => l.option?.positionDelta ?? null)), 1)}</Td>
            <Td num>{""}</Td>
            <Td num>{""}</Td>
            <DailyCell value={group.dailyPnl} base={base} />
            <Td num className={pnlClass(group.unrealizedPnl)}>{signedMoney(group.unrealizedPnl, base)}</Td>
          </tr>
          {group.legs.map((r) => (
            <tr key={r.conid}>
              <Td className="pl-6">{r.symbol}</Td>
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
              <DailyCell value={r.baseDailyPnl} base={base} />
              <Td num className={pnlClass(r.baseUnrealizedPnl)}>{signedMoney(r.baseUnrealizedPnl, base)}</Td>
            </tr>
          ))}
        </Fragment>
      ))}
    </Table>
  );
}

function DailyCell({ value, base }: { value: number | null; base: string }) {
  return (
    <Td num className={pnlClass(value)}>
      {value === null ? "—" : signedMoney(value, base)}
    </Td>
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
