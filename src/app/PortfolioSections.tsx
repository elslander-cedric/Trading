import { connection } from "next/server";
import { gatewayLoginUrl } from "@/lib/ibkr/gateway";
import { money, num, pnlClass, signedMoney } from "@/lib/format";
import { loadPortfolio } from "@/lib/portfolio/load";
import type { Portfolio, Position } from "@/lib/portfolio/model";

/** Account status above the tabs: who, when, and a banner when the gateway can't be used. */
export async function StatusLine({ refreshSeconds }: { refreshSeconds: number }) {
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
        with your LYNX account and approve 2FA. This page picks it up automatically. The Income tab works without it.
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

/** Overview tab: the Account totals. */
export async function TotalsSection() {
  await connection();
  const result = await loadPortfolio();
  if (result.state !== "ok") return <NeedsGateway />;
  return <Totals portfolio={result.portfolio} />;
}

/** Positions tab: every holding, cash and open orders. */
export async function PositionsSection() {
  await connection();
  const result = await loadPortfolio();
  if (result.state !== "ok") return <NeedsGateway />;

  const p = result.portfolio;
  const stocks = p.positions.filter((x) => x.kind !== "option");
  const options = p.positions.filter((x) => x.kind === "option");

  return (
    <div className="space-y-8">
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

function NeedsGateway() {
  return <Empty>Needs the Gateway Session. See the banner above.</Empty>;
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
