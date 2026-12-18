"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import {
  cancelOrderAction,
  reviewComboAction,
  reviewStockAction,
  submitOrderAction,
  ticketContextAction,
  type TicketContextResult,
} from "@/app/orders/actions";
import { money, num, pct } from "@/lib/format";
import { secondsToSubmit, type OrderAction, type OrderReview, type TimeInForce, type TradingModeInfo } from "@/lib/backend/orders";
import { dataTypeLabel, mid } from "@/lib/options/chain";
import type { ComboDraft } from "@/lib/orders/combo";
import {
  applyOrderEvent,
  comboLabel,
  comboMarketableWarning,
  comboTicketProblems,
  defaultNetPrice,
  driftedFromEntry,
  entryDrift,
  limitFor,
  marketableWarning,
  liveOrderWorking,
  newLiveOrder,
  orderFigures,
  parseNumber,
  signedNetPrice,
  stockTicketProblems,
  type LiveOrder,
} from "@/lib/orders/ticket";
import { useOrderEvent, useTradingMode } from "./orderEvents";

/**
 * The order ticket, the Order Review and the placed order's live status, in one dialog for
 * the whole page. Anything can open it with `openOrderTicket`. The ticket helps fill an order
 * in; the backend's order engine is the guard, and its Order Review is always the step
 * before submit (ADR 0002, ADR 0007).
 */

/** What opens the ticket: a Stock or ETF (from a Position, a search or a Trade Idea), or a Combo Draft. */
export type TicketSeed =
  | { kind: "stock"; conid: number; action?: OrderAction; quantity?: number | null; limitPrice?: number | null; idea?: { id: string; entry: number | null } }
  | { kind: "combo"; draft: ComboDraft };

const ORDER_TICKET_EVENT = "order-ticket";

export function openOrderTicket(seed: TicketSeed) {
  window.dispatchEvent(new CustomEvent(ORDER_TICKET_EVENT, { detail: seed }));
}

type Step = { kind: "ticket" } | { kind: "review"; review: OrderReview } | { kind: "placed"; placed: LiveOrder; description: string };

export function OrderTicket({ initialMode }: { initialMode: TradingModeInfo | null }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [seed, setSeed] = useState<TicketSeed | null>(null);
  const [opened, setOpened] = useState(0);
  const [mode] = useTradingMode(initialMode);

  useEffect(() => {
    const onOpen = (e: Event) => {
      setSeed((e as CustomEvent<TicketSeed>).detail);
      setOpened((n) => n + 1);
      dialog.current?.showModal();
    };
    window.addEventListener(ORDER_TICKET_EVENT, onOpen);
    return () => window.removeEventListener(ORDER_TICKET_EVENT, onOpen);
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-label="Order ticket"
      className="m-auto w-[min(44rem,calc(100vw-2rem))] rounded-xl border border-current/20 bg-[var(--background)] p-0 text-[var(--foreground)] backdrop:bg-black/40"
      onClose={() => setSeed(null)}
    >
      {seed && <Ticket key={opened} seed={seed} mode={mode} onClose={() => dialog.current?.close()} />}
    </dialog>
  );
}

function Ticket({ seed, mode, onClose }: { seed: TicketSeed; mode: TradingModeInfo | null; onClose: () => void }) {
  const [context, setContext] = useState<TicketContextResult | null>(null);
  const [step, setStep] = useState<Step>({ kind: "ticket" });
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const conid = seed.kind === "stock" ? seed.conid : seed.draft.underlying.conid;

  useEffect(() => {
    let live = true;
    ticketContextAction(conid).then((r) => live && setContext(r));
    return () => {
      live = false;
    };
  }, [conid]);

  // The stock form.
  const [action, setAction] = useState<OrderAction>(seed.kind === "stock" ? (seed.action ?? "BUY") : "BUY");
  const [quantity, setQuantity] = useState(seed.kind === "stock" ? str(seed.quantity) : String(seed.draft.quantity));
  const [limit, setLimit] = useState(seed.kind === "stock" ? str(seed.limitPrice) : str(defaultNetPrice(seed.draft)?.amount ?? null));
  const [debit, setDebit] = useState(seed.kind === "combo" ? (defaultNetPrice(seed.draft)?.debit ?? true) : true);
  const [tif, setTif] = useState<TimeInForce>("DAY");

  const ctx = context?.ok ? context : null;
  const currency = seed.kind === "stock" ? (ctx?.instrument.currency ?? "") : seed.draft.underlying.currency;
  const qty = parseNumber(quantity);
  const price = parseNumber(limit);
  const multiplier = seed.kind === "combo" ? seed.draft.multiplier : 1;
  const problems =
    seed.kind === "stock"
      ? stockTicketProblems({ action, quantity: qty, limitPrice: price, held: ctx?.held ?? null }, ctx?.instrument.symbol ?? "this Instrument")
      : comboTicketProblems(qty, price);
  // Prefilled from a Trade Idea, the figures wait for the Instrument's currency.
  const figures = currency && qty !== null && price !== null && price > 0 ? orderFigures(qty, price, ctx?.account?.toBase ?? null, ctx?.account?.netLiquidation ?? null, multiplier) : null;
  const ownLimit = mode && currency ? limitFor(mode, currency) : null;
  const q = ctx?.quote ?? null;
  const livePrice = q ? (q.last ?? mid(q.bid, q.ask) ?? q.close) : null;
  const idea = seed.kind === "stock" ? seed.idea : undefined;
  const marketable =
    seed.kind === "stock"
      ? marketableWarning(action, price, q?.bid ?? null, q?.ask ?? null)
      : comboMarketableWarning(price === null ? null : { amount: price, debit }, seed.draft.limitPrice);
  const drifted = idea && ctx ? driftedFromEntry(livePrice, idea.entry, ctx.ideaEntryDriftPercent) : false;

  const review = () =>
    startTransition(async () => {
      setMessage(null);
      const r =
        seed.kind === "stock"
          ? await reviewStockAction({ conId: seed.conid, action, quantity: qty, limitPrice: price, timeInForce: tif, tradeIdeaId: idea?.id })
          : await reviewComboAction({ ...seed.draft, quantity: qty }, signedNetPrice({ amount: price ?? 0, debit }), tif);
      if (r.ok) setStep({ kind: "review", review: r.review });
      else setMessage(r.message);
    });

  const submit = (reviewed: OrderReview) =>
    startTransition(async () => {
      setMessage(null);
      const r = await submitOrderAction(reviewed.reviewId);
      if (r.ok) setStep({ kind: "placed", placed: newLiveOrder(r.submission.journalId, r.submission.orderId), description: reviewed.description ?? "" });
      else setMessage(r.message);
    });

  const title =
    seed.kind === "combo" ? comboLabel(seed.draft) : ctx ? `${ctx.instrument.symbol} ${ctx.instrument.name}` : context && !context.ok ? "Order ticket" : "Loading…";

  return (
    <div className="p-5">
      <div className="mb-4 flex items-baseline gap-3">
        <h2 className="text-lg font-semibold">{step.kind === "ticket" ? title : step.kind === "review" ? "Order Review" : "Order placed"}</h2>
        <span className="text-xs opacity-60">
          {seed.kind === "combo" ? (seed.draft.legs.length === 1 ? "Option, as a one-Leg Combo" : `Combo, ${seed.draft.legs.length} Legs`) : ctx?.instrument.type}
          {currency && ` · ${currency}`}
        </span>
        <button className="ml-auto text-sm underline opacity-70" onClick={onClose}>
          Close
        </button>
      </div>

      {step.kind === "ticket" && (
        <>
          {context && !context.ok && <p className="mb-3 text-sm text-rose-600">{context.message}</p>}
          {idea && (
            <p className="mb-3 text-sm opacity-70">
              From a Trade Idea: the order is linked to it in the Order Journal, and the idea becomes Ordered once the order is placed.
            </p>
          )}
          {seed.kind === "combo" && <LegsTable draft={seed.draft} />}

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-3">
              {seed.kind === "stock" && (
                <Field label="Side">
                  <div className="flex gap-2">
                    {(["BUY", "SELL"] as const).map((a) => (
                      <label key={a} className={chip}>
                        <input type="radio" name="side" checked={action === a} onChange={() => setAction(a)} disabled={a === "SELL" && ctx?.held === 0} />
                        {a === "BUY" ? "Buy" : "Sell from Position"}
                      </label>
                    ))}
                  </div>
                </Field>
              )}
              <div className="grid grid-cols-2 gap-3">
                <Field label={seed.kind === "stock" ? "Quantity (shares)" : "Quantity (Combos)"}>
                  <input className={input} inputMode="numeric" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
                </Field>
                <Field label={seed.kind === "stock" ? `Limit price (${currency})` : "Net limit, per share"}>
                  <input className={input} inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value)} />
                </Field>
              </div>
              {seed.kind === "combo" && (
                <Field label="Net price is">
                  <div className="flex gap-2">
                    <label className={chip}>
                      <input type="radio" name="net" checked={debit} onChange={() => setDebit(true)} /> A debit (paid)
                    </label>
                    <label className={chip}>
                      <input type="radio" name="net" checked={!debit} onChange={() => setDebit(false)} /> A credit (received)
                    </label>
                  </div>
                </Field>
              )}
              <Field label="Time in force">
                <select className={input} value={tif} onChange={(e) => setTif(e.target.value as TimeInForce)}>
                  <option value="DAY">Day</option>
                  <option value="GTC">Good till cancelled</option>
                </select>
              </Field>
            </div>

            <dl className="grid h-fit grid-cols-2 gap-x-4 gap-y-1 rounded-lg bg-current/5 p-3 text-sm">
              {seed.kind === "stock" ? (
                <>
                  <dt className="opacity-60">Bid / ask</dt>
                  <dd className="text-right">
                    <PriceButton value={q?.bid ?? null} onUse={setLimit} /> / <PriceButton value={q?.ask ?? null} onUse={setLimit} />
                  </dd>
                  <dt className="opacity-60">Last</dt>
                  <dd className="text-right">
                    <PriceButton value={q?.last ?? q?.close ?? null} onUse={setLimit} />
                  </dd>
                  <dt className="opacity-60">Held</dt>
                  <dd className="text-right">{ctx?.held === null || !ctx ? "—" : num(ctx.held, 0)}</dd>
                </>
              ) : (
                <>
                  <dt className="opacity-60">Mid</dt>
                  <dd className="text-right">
                    {seed.draft.limitPrice === null ? "A Leg has no bid or ask" : `${num(Math.abs(seed.draft.limitPrice))} ${seed.draft.limitPrice >= 0 ? "debit" : "credit"}`}
                  </dd>
                  <dt className="opacity-60">{seed.draft.underlying.symbol}</dt>
                  <dd className="text-right">{livePrice === null ? "—" : num(livePrice)}</dd>
                </>
              )}
              <dt className="opacity-60">{seed.kind === "combo" ? (debit ? "Net debit" : "Net credit") : "Order value"}</dt>
              <dd className="text-right font-semibold">{figures ? money(figures.value, currency) : "—"}</dd>
              <dt className="opacity-60">% of NLV</dt>
              <dd className="text-right">
                {figures?.ofNlv != null ? pct(figures.ofNlv, 2) : ctx?.account && ctx.account.toBase === null ? `No ${currency} rate on the Account` : "—"}
                {figures?.baseValue != null && ctx?.account && <span className="opacity-60"> · {money(figures.baseValue, ctx.account.baseCurrency)}</span>}
              </dd>
              <dt className="opacity-60">Order Value Limit</dt>
              <dd className="text-right">{ownLimit ? money(ownLimit.amount, ownLimit.currency, 0) : "Not set"}</dd>
              {q && (
                <dd className="col-span-2 text-xs opacity-50">
                  Prices: {dataTypeLabel(q.dataType)}
                </dd>
              )}
            </dl>
          </div>

          {idea && drifted && livePrice !== null && idea.entry !== null && (
            <p className="mt-4 rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm">
              The price now, {num(livePrice)} {currency}, is {pct(entryDrift(livePrice, idea.entry), 1, true)} from the Trade Idea&apos;s entry of {num(idea.entry)}: more
              than {ctx!.ideaEntryDriftPercent}%. Check the limit price before you review.
            </p>
          )}
          {marketable && <p className="mt-4 rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm">{marketable}</p>}
          {seed.kind === "combo" && (
            <p className="mt-3 text-xs opacity-60">The net limit defaults to the Legs&apos; mid. The engine reads every Leg again from IBKR and works out Max Loss itself.</p>
          )}
          {problems.length > 0 && (
            <ul className="mt-4 list-disc pl-5 text-sm opacity-70">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          {message && <p className="mt-4 text-sm text-rose-600">{message}</p>}
          <div className="mt-4 flex gap-2">
            <button className={primary} disabled={pending || problems.length > 0 || (seed.kind === "stock" && !ctx)} onClick={review}>
              {pending ? "Reviewing…" : "Review order"}
            </button>
            <span className="self-center text-xs opacity-60">The review runs the guards and IBKR&apos;s What-if Check. It sends nothing.</span>
          </div>
        </>
      )}

      {step.kind === "review" && (
        <ReviewView
          review={step.review}
          mode={mode}
          pending={pending}
          message={message}
          onSubmit={() => submit(step.review)}
          onAgain={review}
          onBack={() => (setMessage(null), setStep({ kind: "ticket" }))}
        />
      )}

      {step.kind === "placed" && <PlacedView placed={step.placed} description={step.description} mode={mode} />}
    </div>
  );
}

// --- The Order Review ---

function ReviewView({
  review,
  mode,
  pending,
  message,
  onSubmit,
  onAgain,
  onBack,
}: {
  review: OrderReview;
  mode: TradingModeInfo | null;
  pending: boolean;
  message: string | null;
  onSubmit: () => void;
  onAgain: () => void;
  onBack: () => void;
}) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  const left = secondsToSubmit(review, now);
  const trading = mode?.mode === "trading";
  const a = review.assessment;
  const w = review.whatIf;
  const inLimit = (v: number | null) => (v === null || !a?.limitCurrency || a.limitCurrency === a.currency ? "" : ` (${money(v, a.limitCurrency)})`);
  const commission =
    w?.commission != null
      ? money(w.commission, w.commissionCurrency ?? "USD")
      : w?.minCommission != null && w.maxCommission != null
        ? `${money(w.minCommission, w.commissionCurrency ?? "USD")} to ${money(w.maxCommission, w.commissionCurrency ?? "USD")}`
        : "—";

  return (
    <div>
      <p className="mb-3 font-medium">
        {review.description} <span className="text-sm font-normal opacity-60">· {review.account} · {a?.kind ?? "—"}</span>
      </p>
      <dl className="mb-4 grid grid-cols-2 gap-x-4 gap-y-1 rounded-lg bg-current/5 p-3 text-sm md:grid-cols-4">
        <Figure label="Order value" value={a?.orderValue == null ? "—" : money(a.orderValue, a.currency ?? "USD") + inLimit(a.orderValueInLimit)} />
        <Figure label="Max Loss" value={a?.maxLoss == null ? "—" : money(a.maxLoss, a.currency ?? "USD") + inLimit(a.maxLossInLimit)} />
        <Figure
          label="Margin change"
          value={w?.initMarginChange == null ? "—" : `${money(w.initMarginChange, w.marginCurrency ?? "EUR")} initial`}
          note={w?.maintMarginChange == null ? undefined : `${money(w.maintMarginChange, w.marginCurrency ?? "EUR")} maintenance`}
        />
        <Figure label="Commission" value={commission} />
      </dl>
      {a?.orderValueLimit != null && (
        <p className="mb-3 text-xs opacity-60">
          Order Value Limit {money(a.orderValueLimit, a.limitCurrency ?? "EUR", 0)}: both the order value and the Max Loss must be within it.
        </p>
      )}

      {!review.passed ? (
        <div className="mb-4 rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm">
          <p className="font-medium">Refused: there is nothing to submit.</p>
          <ul className="ml-4 list-disc">
            {review.refusals.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
      ) : (
        <p className={`mb-4 rounded-md border px-3 py-2 text-sm ${left > 0 ? "border-emerald-500/40 bg-emerald-500/10" : "border-current/20"}`}>
          {left > 0 ? `Passed. This review can be submitted for ${left} more seconds.` : "This review has expired (60 seconds after the What-if Check). Review again to submit."}
        </p>
      )}
      {w?.warning && <p className="mb-4 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">IBKR: {w.warning}</p>}
      {review.passed && !trading && <p className="mb-4 text-sm opacity-80">Read-only Mode: switch to Trading Mode at the top of the page to submit.</p>}
      {message && <p className="mb-4 text-sm text-rose-600">{message}</p>}

      <div className="flex flex-wrap gap-2">
        <button className={primary} disabled={pending || !review.passed || left <= 0 || !trading} onClick={onSubmit}>
          {pending ? "Working…" : "Submit order"}
        </button>
        <button className={button} disabled={pending} onClick={onAgain}>
          Review again
        </button>
        <button className={button} disabled={pending} onClick={onBack}>
          Change the order
        </button>
      </div>
      <p className="mt-3 text-xs opacity-50">
        Review {review.reviewId}, What-if Check at {new Date(review.reviewedAt).toLocaleTimeString("nl-BE")}
      </p>
    </div>
  );
}

// --- After submit: the order's live status ---

function PlacedView({ placed, description, mode }: { placed: LiveOrder; description: string; mode: TradingModeInfo | null }) {
  const [order, setOrder] = useState(placed);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  useOrderEvent("orderStatus", (data) => setOrder((o) => applyOrderEvent(o, { name: "orderStatus", data })));
  useOrderEvent("orderError", (data) => setOrder((o) => applyOrderEvent(o, { name: "orderError", data })));

  const working = liveOrderWorking(order);
  const cancel = () =>
    startTransition(async () => {
      const r = await cancelOrderAction(order.journalId);
      setMessage(r.ok ? "Cancel requested." : r.message);
    });

  return (
    <div>
      <p className="mb-3 font-medium">{description}</p>
      <dl className="mb-4 grid grid-cols-2 gap-x-4 gap-y-1 rounded-lg bg-current/5 p-3 text-sm md:grid-cols-4">
        <Figure label="Status" value={order.status} />
        <Figure label="Filled" value={`${num(order.filled, 0)}${order.remaining === null ? "" : ` of ${num(order.filled + order.remaining, 0)}`}`} />
        <Figure label="Average price" value={order.avgFillPrice ? num(order.avgFillPrice) : "—"} />
        <Figure label="IBKR order" value={order.orderId === null ? "—" : String(order.orderId)} />
      </dl>
      {order.messages.length > 0 && (
        <ul className="mb-4 space-y-1 text-sm">
          {order.messages.map((m, i) => (
            <li key={i} className="opacity-80">
              IBKR {m.code}: {m.message}
            </li>
          ))}
        </ul>
      )}
      {message && <p className="mb-4 text-sm opacity-80">{message}</p>}
      {working && (
        <button className={button} disabled={pending || mode?.mode !== "trading"} onClick={cancel}>
          {pending ? "Cancelling…" : "Cancel order"}
        </button>
      )}
      {working && mode?.mode !== "trading" && <p className="mt-2 text-xs opacity-60">Cancelling needs Trading Mode.</p>}
      <p className="mt-3 text-xs opacity-50">Order Journal {order.journalId}. The Orders tab lists it with every event.</p>
    </div>
  );
}

// --- Pieces ---

function LegsTable({ draft }: { draft: ComboDraft }) {
  return (
    <table className="mb-4 w-full text-sm tabular-nums">
      <thead>
        <tr className="border-b border-current/10 text-xs opacity-60">
          {["Side", "Option", "Expiry", "Ratio"].map((h) => (
            <th key={h} className="px-2 py-1 text-left font-medium">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {draft.legs.map((l) => (
          <tr key={l.conid} className="border-b border-current/5">
            <td className="px-2 py-1">{l.action === "BUY" ? "Buy" : "Sell"}</td>
            <td className="px-2 py-1">
              {draft.underlying.symbol} {l.strike} {l.right === "C" ? "call" : "put"}
            </td>
            <td className="px-2 py-1">{l.expiry}</td>
            <td className="px-2 py-1">{l.ratio}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function PriceButton({ value, onUse }: { value: number | null; onUse: (v: string) => void }) {
  if (value === null) return <span>—</span>;
  return (
    <button className="underline decoration-dotted underline-offset-2" title="Use as the limit price" onClick={() => onUse(String(value))}>
      {num(value)}
    </button>
  );
}

function Figure({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide opacity-60">{label}</dt>
      <dd className="font-semibold">{value}</dd>
      {note && <dd className="text-xs opacity-60">{note}</dd>}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs uppercase tracking-wide opacity-60">{label}</span>
      {children}
    </label>
  );
}

const str = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));

const input = "w-full rounded-md border border-current/20 bg-transparent px-3 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-[var(--series-1)]";
const button = "rounded-md border border-current/20 px-3 py-1.5 text-sm font-medium hover:bg-current/5 disabled:opacity-40";
const primary = "rounded-md border border-[var(--series-1)] bg-[var(--series-1)] px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40";
const chip = "inline-flex items-center gap-1 rounded-full border border-current/20 px-3 py-1 text-sm hover:bg-current/5";
