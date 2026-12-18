"use client";

import { useEffect, useState, useTransition } from "react";
import { searchAction, type SearchResult } from "@/app/ideas/actions";
import { optionChainAction, optionExpiryAction, type ChainResult, type ExpiryResult } from "@/app/options/actions";
import { money, num, pct } from "@/lib/format";
import { daysToExpiry, dataTypeLabel, mid, type ChainCell } from "@/lib/options/chain";
import { draftCombo, previewCombo, type Bound, type ComboInput, type PricedLeg } from "@/lib/options/combo-preview";
import type { ComboAction } from "@/lib/orders/combo";
import { openOrderTicket } from "./OrderTicket";

/** The Account facts the Combo builder needs to check covered calls and cash-secured puts. */
export type CoverFacts = {
  positions: { conid: number; symbol: string; quantity: number; currency: string }[];
  /** Cash balance per currency. */
  cash: Record<string, number>;
};

/** Fired by "Chain" buttons elsewhere (Positions tab) with the Underlying's conid. */
export const OPTION_CHAIN_EVENT = "option-chain";

type Chain = Extract<ChainResult, { ok: true }>;

const STEPS: { label: string; value: number | null }[] = [
  { label: "Every strike", value: null },
  { label: "Every 2.5", value: 2.5 },
  { label: "Every 5", value: 5 },
  { label: "Every 10", value: 10 },
  { label: "Every 25", value: 25 },
];

export function OptionsPanel({ cover, today }: { cover: CoverFacts | null; today: string }) {
  const [chain, setChain] = useState<ChainResult | null>(null);
  const [legs, setLegs] = useState<PricedLeg[]>([]);
  /** Every Leg of a Combo has one trading class; a Leg from another starts a new Combo. */
  const [legClass, setLegClass] = useState<{ tradingClass: string; multiplier: number } | null>(null);
  const [pending, startTransition] = useTransition();

  const open = (conid: number) =>
    startTransition(async () => {
      setLegs([]);
      setChain(await optionChainAction(conid));
    });

  // "Chain" from a Position row on another tab.
  useEffect(() => {
    const onOpen = (e: Event) => open((e as CustomEvent<number>).detail);
    window.addEventListener(OPTION_CHAIN_EVENT, onOpen);
    return () => window.removeEventListener(OPTION_CHAIN_EVENT, onOpen);
  }, []);

  const addLeg = (cell: ChainCell, action: ComboAction) => {
    const c = cell.contract;
    const sameClass = legClass?.tradingClass === c.tradingClass;
    setLegClass({ tradingClass: c.tradingClass, multiplier: c.multiplier });
    setLegs((current) => [
      ...(sameClass ? current : []).filter((l) => l.conid !== c.conId),
      { conid: c.conId, action, right: c.right, strike: c.strike, expiry: c.expiry, ratio: 1, bid: cell.quote?.bid ?? null, ask: cell.quote?.ask ?? null },
    ]);
  };

  return (
    <div className="space-y-8">
      <p className="text-sm opacity-60">
        Browse an Underlying&apos;s Option Chain and put a Combo together. Everything here is market data and arithmetic; a Combo goes to the order ticket, and its Order Review, from here.
      </p>
      <Start cover={cover} pending={pending} onPick={open} />
      {chain && !chain.ok && <p className="text-sm text-rose-600">{chain.message}</p>}
      {chain?.ok && (
        <>
          <ChainView key={chain.underlying.conid} chain={chain} today={today} legs={legs} onAdd={addLeg} onQuotes={(byConid) => setLegs((ls) => refreshLegs(ls, byConid))} />
          <ComboBuilder chain={chain} legClass={legClass} cover={cover} legs={legs} setLegs={setLegs} />
        </>
      )}
    </div>
  );
}

/** Updates the Legs' quotes from a fresh chain, where the chain shows them. */
function refreshLegs(legs: PricedLeg[], byConid: Map<number, ChainCell>): PricedLeg[] {
  return legs.map((l) => {
    const q = byConid.get(l.conid)?.quote;
    return q ? { ...l, bid: q.bid, ask: q.ask } : l;
  });
}

// --- Picking the Underlying: search or a Position ---

function Start({ cover, pending, onPick }: { cover: CoverFacts | null; pending: boolean; onPick: (conid: number) => void }) {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<SearchResult | null>(null);
  const [searching, startTransition] = useTransition();

  return (
    <section className="rounded-lg border border-current/10 p-4">
      <h2 className="mb-3 text-lg font-semibold">Option Chain</h2>
      <div className="grid gap-6 md:grid-cols-2">
        <div>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              startTransition(async () => setResult(await searchAction(query)));
            }}
          >
            <label className="sr-only" htmlFor="chain-search">
              Underlying ticker or company name
            </label>
            <input id="chain-search" className={input} placeholder="Underlying, e.g. SPY or AAPL" value={query} onChange={(e) => setQuery(e.target.value)} />
            <button className={button} disabled={searching || query.trim() === ""}>
              {searching ? "Searching…" : "Search"}
            </button>
          </form>
          {result?.state === "backend-down" && <p className="mt-3 text-sm opacity-70">Search needs the trading backend and IB Gateway. See the status line above.</p>}
          {result?.state === "error" && <p className="mt-3 text-sm text-rose-600">{result.message}</p>}
          {result?.state === "ok" && result.instruments.length === 0 && <p className="mt-3 text-sm opacity-70">No Stocks or ETFs found.</p>}
          {result?.state === "ok" && result.instruments.length > 0 && (
            <ul className="mt-3 divide-y divide-current/10 rounded-lg border border-current/10 text-sm">
              {result.instruments.map((i) => (
                <li key={i.conid}>
                  <button className="flex w-full items-baseline gap-2 px-3 py-2 text-left hover:bg-current/5" onClick={() => onPick(i.conid)}>
                    <span className="font-semibold">{i.symbol}</span>
                    <span className="truncate opacity-70">{i.name}</span>
                    <span className="ml-auto whitespace-nowrap text-xs opacity-50">
                      {i.type} · {i.exchange} · {i.currency}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <p className="mb-2 text-xs uppercase tracking-wide opacity-60">Or a Position&apos;s Underlying</p>
          {!cover ? (
            <p className="text-sm opacity-60">Needs IB Gateway through the trading backend. See the line under the Account status.</p>
          ) : cover.positions.length === 0 ? (
            <p className="text-sm opacity-60">No Stock or ETF Positions.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {cover.positions.map((p) => (
                <button key={p.conid} className={chip} onClick={() => onPick(p.conid)}>
                  {p.symbol} <span className="opacity-50">{num(p.quantity, 0)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      {pending && <p className="mt-4 text-sm opacity-60">Loading the Option Chain…</p>}
    </section>
  );
}

// --- The chain ---

function ChainView({
  chain,
  today,
  legs,
  onAdd,
  onQuotes,
}: {
  chain: Chain;
  today: string;
  legs: PricedLeg[];
  onAdd: (cell: ChainCell, action: ComboAction) => void;
  onQuotes: (byConid: Map<number, ChainCell>) => void;
}) {
  const [classIndex, setClassIndex] = useState(0);
  const cls = chain.classes[classIndex];
  const [expiry, setExpiry] = useState(cls.expirations[0]);
  const [step, setStep] = useState<number | null>(null);
  const [result, setResult] = useState<ExpiryResult | null>(null);
  const [pending, startTransition] = useTransition();
  const price = chain.price;

  const load = () =>
    startTransition(async () => {
      const r = await optionExpiryAction(chain.underlying.conid, cls.tradingClass, expiry, price, step);
      setResult(r);
      if (r.ok) {
        const byConid = new Map<number, ChainCell>();
        for (const row of r.rows) for (const cell of [row.call, row.put]) if (cell) byConid.set(cell.contract.conId, cell);
        onQuotes(byConid);
      }
    });

  // Load on open and whenever the expiry, class or step changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [classIndex, expiry, step]);

  const ccy = chain.underlying.currency;
  const legAction = (conid: number) => legs.find((l) => l.conid === conid)?.action ?? null;

  return (
    <section className="rounded-lg border border-current/10 p-4">
      <div className="mb-4 flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h2 className="text-lg font-semibold">
          {chain.underlying.symbol} <span className="text-sm font-normal opacity-60">{chain.underlying.name}</span>
        </h2>
        <span className="text-sm">
          {price === null ? "No price" : money(price, ccy)} <span className="opacity-60">· {dataTypeLabel(chain.dataType)}</span>
        </span>
      </div>
      <div className="mb-4 flex flex-wrap items-end gap-3 text-sm">
        {chain.classes.length > 1 && (
          <label className="flex flex-col gap-1">
            <span className="text-xs opacity-60">Trading class</span>
            <select
              className={input}
              value={classIndex}
              onChange={(e) => {
                const i = Number(e.target.value);
                setClassIndex(i);
                setExpiry(chain.classes[i].expirations[0]);
              }}
            >
              {chain.classes.map((c, i) => (
                <option key={c.tradingClass} value={i}>
                  {c.tradingClass} (×{c.multiplier})
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="flex flex-col gap-1">
          <span className="text-xs opacity-60">Expiry</span>
          <select className={input} value={expiry} onChange={(e) => setExpiry(e.target.value)}>
            {cls.expirations.map((e) => (
              <option key={e} value={e}>
                {e} ({daysToExpiry(e, today)} days)
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs opacity-60">Strikes</span>
          <select className={input} value={step ?? ""} onChange={(e) => setStep(e.target.value === "" ? null : Number(e.target.value))}>
            {STEPS.map((s) => (
              <option key={s.label} value={s.value ?? ""}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <button className={button} onClick={load} disabled={pending || price === null}>
          {pending ? "Loading…" : "Refresh quotes"}
        </button>
      </div>

      {price === null && <p className="text-sm text-rose-600">IBKR sent no price for {chain.underlying.symbol}, so the chain can&apos;t be centred on it.</p>}
      {result && !result.ok && <p className="text-sm text-rose-600">{result.message}</p>}
      {result?.ok && (
        <>
          <p className="mb-2 text-xs opacity-60">
            {dataTypeLabel(result.dataType)} · {result.rows.length} strikes around the money · multiplier {cls.multiplier} · loaded{" "}
            {new Date(result.loadedAt).toLocaleTimeString("nl-BE")}. Buy (B) or sell (S) a call or put to add it as a Leg.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm tabular-nums">
              <thead>
                <tr className="text-xs opacity-60">
                  <th colSpan={6} className="pb-1 text-left font-medium">Calls</th>
                  <th />
                  <th colSpan={6} className="pb-1 text-right font-medium">Puts</th>
                </tr>
                <tr className="border-b border-current/10 text-xs opacity-60">
                  {["", "Bid", "Ask", "Last", "IV", "Delta", "Strike", "Bid", "Ask", "Last", "IV", "Delta", ""].map((h, i) => (
                    <th key={i} className={`px-2 py-1 font-medium ${i === 6 ? "text-center" : "text-right"}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row) => {
                  const ref = result.underlyingPrice ?? price ?? 0;
                  return (
                    <tr key={row.strike} className="border-b border-current/5">
                      <AddButtons cell={row.call} chosen={row.call ? legAction(row.call.contract.conId) : null} onAdd={onAdd} />
                      <Quote cell={row.call} itm={row.strike < ref} />
                      <td className="px-2 py-1 text-center font-semibold">{num(row.strike, row.strike % 1 === 0 ? 0 : 1)}</td>
                      <Quote cell={row.put} itm={row.strike > ref} />
                      <AddButtons cell={row.put} chosen={row.put ? legAction(row.put.contract.conId) : null} onAdd={onAdd} />
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs opacity-60">Shaded: in the money. IV and Delta are IBKR&apos;s model values.</p>
        </>
      )}
    </section>
  );
}

function Quote({ cell, itm }: { cell: ChainCell | null; itm: boolean }) {
  const q = cell?.quote ?? null;
  const shade = itm ? "bg-current/5" : "";
  const p = (v: number | null | undefined) => (v === null || v === undefined ? "—" : num(v));
  return (
    <>
      <td className={`px-2 py-1 text-right ${shade}`}>{p(q?.bid)}</td>
      <td className={`px-2 py-1 text-right ${shade}`}>{p(q?.ask)}</td>
      <td className={`px-2 py-1 text-right ${shade}`}>{p(q?.last ?? q?.close)}</td>
      <td className={`px-2 py-1 text-right ${shade}`}>{q?.impliedVol == null ? "—" : pct(q.impliedVol)}</td>
      <td className={`px-2 py-1 text-right ${shade}`}>{q?.delta == null ? "—" : num(q.delta, 2)}</td>
    </>
  );
}

function AddButtons({ cell, chosen, onAdd }: { cell: ChainCell | null; chosen: ComboAction | null; onAdd: (cell: ChainCell, action: ComboAction) => void }) {
  if (!cell) return <td />;
  const name = `${cell.contract.right === "C" ? "call" : "put"} ${cell.contract.strike}`;
  const style = (a: ComboAction) => `${tiny} ${chosen === a ? (a === "BUY" ? "bg-emerald-500/20" : "bg-rose-500/20") : ""}`;
  return (
    <td className="whitespace-nowrap px-1 py-1 text-center">
      <button className={style("BUY")} title={`Buy the ${name}`} aria-label={`Buy the ${name}`} onClick={() => onAdd(cell, "BUY")}>
        B
      </button>{" "}
      <button className={style("SELL")} title={`Sell the ${name}`} aria-label={`Sell the ${name}`} onClick={() => onAdd(cell, "SELL")}>
        S
      </button>
    </td>
  );
}

// --- The Combo builder ---

function ComboBuilder({
  chain,
  legClass,
  cover,
  legs,
  setLegs,
}: {
  chain: Chain;
  legClass: { tradingClass: string; multiplier: number } | null;
  cover: CoverFacts | null;
  legs: PricedLeg[];
  setLegs: (update: (legs: PricedLeg[]) => PricedLeg[]) => void;
}) {
  const [quantity, setQuantity] = useState("1");
  const ccy = chain.underlying.currency;
  const cls = legClass ?? chain.classes[0];

  const ordered = [...legs].sort((a, b) => a.right.localeCompare(b.right) || a.strike - b.strike);
  const input: ComboInput = {
    underlying: { conid: chain.underlying.conid, symbol: chain.underlying.symbol, currency: ccy },
    tradingClass: cls.tradingClass,
    multiplier: cls.multiplier,
    legs: ordered,
    quantity: Number(quantity),
  };
  const account = {
    sharesHeld: cover ? (cover.positions.find((p) => p.conid === chain.underlying.conid)?.quantity ?? 0) : null,
    cash: cover ? (cover.cash[ccy] ?? 0) : null,
    underlyingPrice: chain.price,
  };
  const preview = previewCombo(input, account);
  const draft = draftCombo(input, preview);

  const update = (conid: number, change: Partial<PricedLeg>) => setLegs((ls) => ls.map((l) => (l.conid === conid ? { ...l, ...change } : l)));
  const bound = (b: Bound | null) => (b === null ? "—" : b === "unlimited" ? "Unlimited" : money(b, ccy));

  return (
    <section className="rounded-lg border border-current/10 p-4">
      <div className="mb-3 flex items-baseline justify-between gap-4">
        <h2 className="text-lg font-semibold">Combo</h2>
        {legs.length > 0 && (
          <button className={button} onClick={() => setLegs(() => [])}>
            Clear
          </button>
        )}
      </div>
      {legs.length === 0 ? (
        <p className="text-sm opacity-60">No Legs yet. Use B or S in the chain above, for example buy one put and sell a higher one for a vertical.</p>
      ) : (
        <>
          <table className="mb-4 w-full text-sm tabular-nums">
            <thead>
              <tr className="border-b border-current/10 text-xs opacity-60">
                {["Side", "Option", "Expiry", "Ratio", "Bid", "Ask", "Mid", ""].map((h) => (
                  <th key={h} className="px-2 py-1 text-left font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ordered.map((l) => (
                <tr key={l.conid} className="border-b border-current/5">
                  <td className="px-2 py-1">
                    <select
                      className={small}
                      aria-label="Side"
                      value={l.action}
                      onChange={(e) => update(l.conid, { action: e.target.value as ComboAction })}
                    >
                      <option value="BUY">Buy</option>
                      <option value="SELL">Sell</option>
                    </select>
                  </td>
                  <td className="px-2 py-1">
                    {chain.underlying.symbol} {num(l.strike, l.strike % 1 === 0 ? 0 : 1)} {l.right === "C" ? "call" : "put"}
                  </td>
                  <td className="px-2 py-1">{l.expiry}</td>
                  <td className="px-2 py-1">
                    <input
                      className={`${small} w-16`}
                      aria-label="Ratio"
                      type="number"
                      min={1}
                      step={1}
                      value={l.ratio}
                      onChange={(e) => update(l.conid, { ratio: Number(e.target.value) })}
                    />
                  </td>
                  <td className="px-2 py-1">{l.bid === null ? "—" : num(l.bid)}</td>
                  <td className="px-2 py-1">{l.ask === null ? "—" : num(l.ask)}</td>
                  <td className="px-2 py-1">{mid(l.bid, l.ask) === null ? "—" : num(mid(l.bid, l.ask)!)}</td>
                  <td className="px-2 py-1 text-right">
                    <button className={tiny} aria-label="Remove Leg" title="Remove Leg" onClick={() => setLegs((ls) => ls.filter((x) => x.conid !== l.conid))}>
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <label className="mb-4 flex items-center gap-2 text-sm">
            <span className="opacity-60">Quantity (Combos)</span>
            <input className={`${small} w-20`} type="number" min={1} step={1} value={quantity} onChange={(e) => setQuantity(e.target.value)} />
          </label>

          <div className="mb-4 grid grid-cols-2 gap-4 md:grid-cols-4">
            <Tile
              label={preview.netPrice === null ? "Net at mid" : preview.netPrice >= 0 ? "Net debit at mid" : "Net credit at mid"}
              value={preview.netAmount === null ? "—" : money(Math.abs(preview.netAmount), ccy)}
              note={preview.netPrice === null ? "A Leg has no bid or ask" : `${num(Math.abs(preview.netPrice))} per share`}
            />
            <Tile label="Max Loss" value={bound(preview.maxLoss)} note={preview.cover.shares > 0 ? "Covering shares included" : "At expiry"} />
            <Tile label="Max gain" value={bound(preview.maxGain)} note="At expiry" />
            <Tile
              label="Breakevens"
              value={preview.breakevens.length === 0 ? "—" : preview.breakevens.map((b) => num(b)).join(" · ")}
              note={`${chain.underlying.symbol} at expiry`}
            />
          </div>

          {preview.definedRisk ? (
            <p className="mb-4 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm">
              Defined Risk
              {preview.cover.shares > 0 && ` · covered by ${num(preview.cover.shares, 0)} shares of ${chain.underlying.symbol}`}
              {preview.cover.cash > 0 && ` · secured by ${money(preview.cover.cash, ccy)} cash`}
            </p>
          ) : (
            <div className="mb-4 rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm">
              <p className="font-medium">Not allowed: the app sends only Defined Risk orders.</p>
              <ul className="ml-4 list-disc">
                {preview.problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
          )}

          {draft.ok && (
            <div className="mb-3 flex items-center gap-3">
              <button className={button} onClick={() => openOrderTicket({ kind: "combo", draft: draft.draft })}>
                Order ticket
              </button>
              <span className="text-xs opacity-60">
                {legs.length === 1 ? "A single Option goes as a one-Leg Combo." : "Opens the ticket with this Combo Draft."} The Order Review comes before anything is sent.
              </span>
            </div>
          )}
          <p className="mb-2 text-xs opacity-60">
            These figures are for display only: the order engine works Max Loss out again and that is the guard.
          </p>
          {draft.ok && (
            <details className="text-sm">
              <summary className="cursor-pointer opacity-70">Draft Combo for the order ticket</summary>
              <pre className="mt-2 overflow-x-auto rounded-md bg-current/5 p-3 text-xs">{JSON.stringify(draft.draft, null, 2)}</pre>
            </details>
          )}
        </>
      )}
    </section>
  );
}

function Tile({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="rounded-lg border border-current/10 p-3">
      <div className="text-xs uppercase tracking-wide opacity-60">{label}</div>
      <div className="mt-1 text-lg font-semibold">{value}</div>
      <div className="text-xs opacity-60">{note}</div>
    </div>
  );
}

const input = "rounded-md border border-current/20 bg-transparent px-3 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-[var(--series-1)]";
const small = "rounded border border-current/20 bg-transparent px-2 py-0.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-[var(--series-1)]";
const button = "rounded-md border border-current/20 px-3 py-1.5 text-sm font-medium hover:bg-current/5 disabled:opacity-40";
const tiny = "rounded border border-current/20 px-1.5 text-xs hover:bg-current/10";
const chip = "inline-flex items-center gap-1 rounded-full border border-current/20 px-3 py-1 text-sm hover:bg-current/5";
