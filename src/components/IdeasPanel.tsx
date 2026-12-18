"use client";

import { useEffect, useState, useTransition } from "react";
import {
  checklistAction,
  priceAction,
  refreshEvidenceAction,
  saveIdeaAction,
  searchAction,
  transitionAction,
  type ChecklistResult,
  type IdeaFields,
  type PriceResult,
  type SearchResult,
} from "@/app/ideas/actions";
import { ChecklistView } from "@/components/ChecklistView";
import { ScreenerPanel } from "@/components/ScreenerPanel";
import { openOrderTicket } from "@/components/OrderTicket";
import { money, num, pct } from "@/lib/format";
import {
  effectiveState,
  latestEvidence,
  ideaValue,
  plannedRisk,
  quantityForAmount,
  quantityForRisk,
  readinessProblems,
  type IdeaInstrument,
  type IdeaState,
  type IdeaTransition,
  type TradeIdea,
} from "@/lib/ideas/model";

export type AccountFacts = {
  baseCurrency: string;
  netLiquidation: number;
  /** Units of the Base Currency per unit of each currency. */
  toBase: Record<string, number>;
  positions: { conid: number; symbol: string; quantity: number; currency: string; price: number }[];
};

/** Fired by "New Trade Idea" buttons elsewhere (Positions tab) with the conid. */
export const NEW_IDEA_EVENT = "new-trade-idea";

/** Fired by the Trades tab's Idea column with a Trade Idea's id. */
export const OPEN_IDEA_EVENT = "open-trade-idea";

type Editing =
  | { kind: "new"; instrument: Pick<IdeaInstrument, "conid" | "symbol" | "currency"> & Partial<IdeaInstrument> }
  | { kind: "edit"; idea: TradeIdea };

const STATE_ORDER: IdeaState[] = ["ready", "draft", "expired", "ordered", "dropped"];
const STATE_LABEL: Record<IdeaState, string> = {
  ready: "Ready",
  draft: "Draft",
  expired: "Expired",
  ordered: "Ordered",
  dropped: "Dropped",
};

export function IdeasPanel({ ideas, account, today }: { ideas: TradeIdea[]; account: AccountFacts | null; today: string }) {
  const [editing, setEditing] = useState<Editing | null>(null);

  // "New Trade Idea" from a Position row on another tab.
  useEffect(() => {
    const onNew = (e: Event) => {
      const conid = (e as CustomEvent<number>).detail;
      const p = account?.positions.find((x) => x.conid === conid);
      if (p) setEditing({ kind: "new", instrument: { conid: p.conid, symbol: p.symbol, currency: p.currency } });
    };
    window.addEventListener(NEW_IDEA_EVENT, onNew);
    return () => window.removeEventListener(NEW_IDEA_EVENT, onNew);
  }, [account]);

  // An idea from the Trades tab's Idea column.
  useEffect(() => {
    const onOpen = (e: Event) => {
      const idea = ideas.find((i) => i.id === (e as CustomEvent<string>).detail);
      if (idea) setEditing({ kind: "edit", idea });
    };
    window.addEventListener(OPEN_IDEA_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_IDEA_EVENT, onOpen);
  }, [ideas]);

  // Keep an open edit in step with what the server saved.
  const current = editing?.kind === "edit" ? ideas.find((i) => i.id === editing.idea.id) ?? editing.idea : null;

  return (
    <div className="space-y-8">
      <p className="text-sm opacity-60">
        A Trade Idea records what you plan to do and why. It lays out facts and never tells you what to buy or sell.
        An order from a saved idea goes through the order ticket and its Order Review.
      </p>

      {editing ? (
        <IdeaForm
          key={editing.kind === "edit" ? editing.idea.id : `new-${editing.instrument.conid}`}
          editing={current ? { kind: "edit", idea: current } : editing}
          account={account}
          today={today}
          onDone={(idea) => setEditing(idea ? { kind: "edit", idea } : null)}
          onClose={() => setEditing(null)}
        />
      ) : (
        <Start account={account} onPick={(instrument) => setEditing({ kind: "new", instrument })} />
      )}

      <IdeaList ideas={ideas} today={today} onOpen={(idea) => setEditing({ kind: "edit", idea })} />
    </div>
  );
}

// --- Starting a new idea: search or a Position ---

function Start({ account, onPick }: { account: AccountFacts | null; onPick: (i: IdeaInstrument) => void }) {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<SearchResult | null>(null);
  const [pending, startTransition] = useTransition();

  const search = () =>
    startTransition(async () => {
      setResult(await searchAction(query));
    });

  return (
    <section className="rounded-lg border border-current/10 p-4">
      <h2 className="mb-3 text-lg font-semibold">New Trade Idea</h2>
      <div className="grid gap-6 md:grid-cols-2">
        <div>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              search();
            }}
          >
            <label className="sr-only" htmlFor="idea-search">
              Ticker or company name
            </label>
            <input
              id="idea-search"
              className={input}
              placeholder="Ticker or company name, e.g. ASML"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button className={button} disabled={pending || query.trim() === ""}>
              {pending ? "Searching…" : "Search"}
            </button>
          </form>
          <SearchResults result={result} onPick={onPick} />
        </div>
        <div>
          <p className="mb-2 text-xs uppercase tracking-wide opacity-60">Or start from a Position</p>
          {!account ? (
            <p className="text-sm opacity-60">Needs IB Gateway through the trading backend. See the line under the Account status.</p>
          ) : account.positions.length === 0 ? (
            <p className="text-sm opacity-60">No Stock or ETF Positions.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {account.positions.map((p) => (
                <button
                  key={p.conid}
                  className={chip}
                  onClick={() => onPick({ conid: p.conid, symbol: p.symbol, currency: p.currency } as IdeaInstrument)}
                >
                  {p.symbol} <span className="opacity-50">{num(p.quantity, 0)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="mt-6 border-t border-current/10 pt-4">
        <ScreenerPanel onPick={onPick} />
      </div>
    </section>
  );
}

function SearchResults({ result, onPick }: { result: SearchResult | null; onPick: (i: IdeaInstrument) => void }) {
  if (!result) return null;
  if (result.state === "backend-down") return <p className="mt-3 text-sm opacity-70">Search needs the trading backend and IB Gateway. See the status line above.</p>;
  if (result.state === "error") return <p className="mt-3 text-sm text-rose-600">{result.message}</p>;
  if (result.instruments.length === 0) return <p className="mt-3 text-sm opacity-70">No Stocks or ETFs found.</p>;
  return (
    <ul className="mt-3 divide-y divide-current/10 rounded-lg border border-current/10 text-sm">
      {result.instruments.map((i) => (
        <li key={i.conid}>
          <button className="flex w-full items-baseline gap-2 px-3 py-2 text-left hover:bg-current/5" onClick={() => onPick(i)}>
            <span className="font-semibold">{i.symbol}</span>
            <span className="truncate opacity-70">{i.name}</span>
            <span className="ml-auto whitespace-nowrap text-xs opacity-50">
              {i.type} · {i.exchange} · {i.currency}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

// --- The form ---

type FormValues = { side: "buy" | "sell"; reason: string; entryLimit: string; quantity: string; stopLevel: string; targetLevel: string; actBy: string };

const str = (n: number | null) => (n === null ? "" : String(n));
const parseNum = (s: string): number | null => {
  const t = s.trim().replace(",", ".");
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

function IdeaForm({
  editing,
  account,
  today,
  onDone,
  onClose,
}: {
  editing: Editing;
  account: AccountFacts | null;
  today: string;
  onDone: (idea: TradeIdea | null) => void;
  onClose: () => void;
}) {
  const idea = editing.kind === "edit" ? editing.idea : null;
  const instrument = idea ? idea.instrument : editing.kind === "new" ? editing.instrument : null!;
  const held = account?.positions.find((p) => p.conid === instrument.conid)?.quantity ?? (account ? 0 : null);
  const marketPrice = account?.positions.find((p) => p.conid === instrument.conid)?.price ?? null;
  const toBase = account?.toBase[instrument.currency] ?? null;
  const base = account?.baseCurrency ?? "EUR";
  const state = idea ? effectiveState(idea, today) : "draft";
  const locked = idea?.state === "ordered" || idea?.state === "dropped";

  const [v, setV] = useState<FormValues>(() => ({
    side: idea?.side ?? "buy",
    reason: idea?.reason ?? "",
    entryLimit: str(idea?.entryLimit ?? null),
    quantity: str(idea?.quantity ?? null),
    stopLevel: str(idea?.stopLevel ?? null),
    targetLevel: str(idea?.targetLevel ?? null),
    actBy: idea?.actBy ?? "",
  }));
  const [amount, setAmount] = useState("");
  const [risk, setRisk] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const set = (k: keyof FormValues) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });

  const fields: IdeaFields = {
    side: v.side,
    reason: v.reason,
    entryLimit: parseNum(v.entryLimit),
    quantity: parseNum(v.quantity),
    stopLevel: v.side === "buy" ? parseNum(v.stopLevel) : null,
    targetLevel: v.side === "buy" ? parseNum(v.targetLevel) : null,
    actBy: v.actBy || null,
  };
  const draft = { ...fields, instrument: { ...instrument, name: "", exchange: "", type: "Stock" as const } };
  const problems = readinessProblems(draft, { heldQuantity: held });
  const value = toBase === null ? null : ideaValue(fields, toBase);
  const risked = toBase === null ? null : plannedRisk(fields, toBase);
  const entry = fields.entryLimit;

  // The checklist: a live preview for a new idea, the frozen Evidence plus today's price for a saved one.
  const [preview, setPreview] = useState<ChecklistResult | null>(null);
  const [now, setNow] = useState<PriceResult | null>(null);
  const conid = instrument.conid;
  const isNew = idea === null;
  useEffect(() => {
    let live = true;
    if (isNew) checklistAction(conid).then((r) => live && setPreview(r));
    else priceAction(conid).then((r) => live && setNow(r));
    return () => {
      live = false;
    };
  }, [conid, isNew]);
  const frozen = idea ? latestEvidence(idea) : null;
  const evidence = frozen ?? (preview?.ok ? preview.checklist.evidence : null);
  const chart = preview?.ok ? preview.checklist.chart : now?.ok ? now.chart : null;
  const atrNow = evidence?.facts.atr ?? null;
  const priceNow = now?.ok ? now.quote?.last ?? null : null;

  const run = (fn: () => Promise<{ ok: true; idea: TradeIdea } | { ok: false; message: string }>) =>
    startTransition(async () => {
      const r = await fn();
      if (r.ok) {
        setMessage(null);
        onDone(r.idea);
      } else setMessage(r.message);
    });
  const target = idea ? { id: idea.id } : { conid: instrument.conid };
  const save = (markReady: boolean) => run(() => saveIdeaAction(target, fields, markReady));
  const move = (to: IdeaTransition) => idea && run(() => transitionAction(idea.id, to));

  return (
    <section className="rounded-lg border border-current/10 p-4">
      <div className="mb-4 flex flex-wrap items-baseline gap-x-3">
        <h2 className="text-lg font-semibold">
          {instrument.symbol}
          {instrument.name && <span className="ml-2 text-sm font-normal opacity-60">{instrument.name}</span>}
        </h2>
        <span className="text-xs opacity-60">
          {[instrument.type, instrument.exchange, instrument.currency].filter(Boolean).join(" · ")}
          {held !== null && held > 0 && ` · you hold ${num(held, 0)}`}
          {marketPrice !== null && ` · last ${num(marketPrice)}`}
        </span>
        <StateBadge state={state} />
        <button className="ml-auto text-sm underline opacity-70" onClick={onClose}>
          Close
        </button>
      </div>

      <fieldset disabled={locked || pending} className="grid gap-4 md:grid-cols-2">
        <div className="space-y-4">
          <Field label="Side">
            <div className="flex gap-2">
              <label className={chip}>
                <input type="radio" name="side" checked={v.side === "buy"} onChange={() => setV({ ...v, side: "buy" })} disabled={!!idea} /> Buy
              </label>
              <label className={chip}>
                <input
                  type="radio"
                  name="side"
                  checked={v.side === "sell"}
                  onChange={() => setV({ ...v, side: "sell" })}
                  disabled={!!idea || held === 0}
                />{" "}
                Sell from Position
              </label>
            </div>
          </Field>
          <Field label="Your reason">
            <textarea className={`${input} min-h-24`} value={v.reason} onChange={set("reason")} placeholder="Why this, why now, in your own words." />
          </Field>
          <Field label="Act by (optional)">
            <input type="date" className={input} value={v.actBy} min={today} onChange={set("actBy")} />
          </Field>
        </div>

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label={`Entry limit (${instrument.currency})`}>
              <input className={input} inputMode="decimal" value={v.entryLimit} onChange={set("entryLimit")} />
            </Field>
            <Field label="Quantity (shares)">
              <input className={input} inputMode="numeric" value={v.quantity} onChange={set("quantity")} />
            </Field>
            {v.side === "buy" && (
              <>
                <Field label={`Stop Level (${instrument.currency})`}>
                  <input className={input} inputMode="decimal" value={v.stopLevel} onChange={set("stopLevel")} />
                </Field>
                <Field label={`Target Level (${instrument.currency}, optional)`}>
                  <input className={input} inputMode="decimal" value={v.targetLevel} onChange={set("targetLevel")} />
                </Field>
              </>
            )}
          </div>

          {v.side === "buy" && (
            <div className="grid grid-cols-2 gap-3 rounded-lg bg-current/5 p-3">
              <Field label={`Size from amount (${instrument.currency})`}>
                <div className="flex gap-2">
                  <input className={input} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
                  <button
                    type="button"
                    className={button}
                    disabled={entry === null || parseNum(amount) === null}
                    onClick={() => setV({ ...v, quantity: String(quantityForAmount(parseNum(amount)!, entry!)) })}
                  >
                    Use
                  </button>
                </div>
              </Field>
              <Field label={`Size from Planned Risk (${base})`}>
                <div className="flex gap-2">
                  <input className={input} inputMode="decimal" value={risk} onChange={(e) => setRisk(e.target.value)} />
                  <button
                    type="button"
                    className={button}
                    disabled={entry === null || fields.stopLevel === null || parseNum(risk) === null || toBase === null}
                    onClick={() => setV({ ...v, quantity: String(quantityForRisk(parseNum(risk)!, entry!, fields.stopLevel!, toBase!)) })}
                  >
                    Use
                  </button>
                </div>
              </Field>
            </div>
          )}

          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
            <dt className="opacity-60">Value</dt>
            <dd className="text-right">
              {value === null ? "—" : money(value, base)}
              {value !== null && account && <span className="opacity-60"> · {pct(value / account.netLiquidation)} of NLV</span>}
            </dd>
            {v.side === "buy" && (
              <>
                <dt className="opacity-60">Planned Risk</dt>
                <dd className="text-right">{risked === null ? "—" : money(risked, base)}</dd>
                <dt className="opacity-60">Stop distance</dt>
                <dd className="text-right">
                  {entry && fields.stopLevel ? pct((entry - fields.stopLevel) / entry) : "—"}
                  {entry && fields.stopLevel && atrNow ? <span className="opacity-60"> · {num((entry - fields.stopLevel) / atrNow, 1)} ATR</span> : null}
                </dd>
                <dt className="opacity-60">Target distance</dt>
                <dd className="text-right">{entry && fields.targetLevel ? pct((fields.targetLevel - entry) / entry) : "—"}</dd>
              </>
            )}
          </dl>
          {toBase === null && account && (
            <p className="text-xs opacity-60">No {instrument.currency} rate on the Account, so amounts in {base} can&apos;t be shown.</p>
          )}
        </div>
      </fieldset>

      {!locked && problems.length > 0 && (
        <ul className="mt-4 list-disc pl-5 text-sm opacity-70">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      {message && <p className="mt-4 text-sm text-rose-600">{message}</p>}

      <div className="mt-4 flex flex-wrap gap-2">
        {!locked && (
          <>
            <button className={button} disabled={pending} onClick={() => save(false)}>
              {idea ? "Save" : "Save as Draft"}
            </button>
            {idea?.state !== "ready" && (
              <button className={primary} disabled={pending || problems.length > 0} onClick={() => save(true)}>
                Save and mark Ready
              </button>
            )}
            {idea?.state === "ready" && (
              <button className={button} disabled={pending} onClick={() => move("draft")}>
                Back to Draft
              </button>
            )}
            {idea && (
              <button className={button} disabled={pending} onClick={() => move("dropped")}>
                Drop
              </button>
            )}
            {idea && state !== "expired" && (
              <button
                className={button}
                disabled={pending}
                title="Opens the order ticket with the saved idea's side, quantity and entry"
                onClick={() =>
                  openOrderTicket({
                    kind: "stock",
                    conid: idea.instrument.conid,
                    action: idea.side === "buy" ? "BUY" : "SELL",
                    quantity: idea.quantity,
                    limitPrice: idea.entryLimit,
                    idea: { id: idea.id, entry: idea.entryLimit },
                  })
                }
              >
                Order ticket
              </button>
            )}
          </>
        )}
        {idea?.state === "dropped" && (
          <button className={button} disabled={pending} onClick={() => move("reopen")}>
            Reopen as Draft
          </button>
        )}
      </div>
      <div className="mt-6 border-t border-current/10 pt-4">
        <div className="mb-3 flex flex-wrap items-baseline gap-x-3">
          <h3 className="text-base font-semibold">Research Checklist</h3>
          {idea && <span className="text-xs opacity-60">{idea.evidence.length === 1 ? "1 version" : `${idea.evidence.length} versions`}</span>}
          {frozen && priceNow !== null && frozen.facts.last !== null && (
            <span className="text-xs opacity-60">
              Price now {num(priceNow)} {instrument.currency} ({pct(priceNow / frozen.facts.last - 1, 1, true)} since the Evidence)
            </span>
          )}
          {idea && !locked && (
            <button className={`${button} ml-auto`} disabled={pending} onClick={() => run(() => refreshEvidenceAction(idea.id))}>
              {pending ? "Working…" : "Refresh Evidence"}
            </button>
          )}
        </div>
        {evidence ? (
          <ChecklistView evidence={evidence} frozen={!!frozen} today={today} actBy={fields.actBy} chart={chart} currency={instrument.currency} />
        ) : isNew && !preview ? (
          <p className="text-sm opacity-60">Gathering the checklist from IBKR…</p>
        ) : preview && !preview.ok ? (
          <p className="text-sm text-rose-600">{preview.message}</p>
        ) : (
          <p className="text-sm opacity-60">No Evidence saved yet. Refresh it once IB Gateway is connected.</p>
        )}
      </div>

      {idea && (
        <p className="mt-4 text-xs opacity-50">
          {idea.history.map((h) => `${STATE_LABEL[h.state]} ${new Date(h.at).toLocaleString("nl-BE")}`).join(" → ")}
        </p>
      )}
    </section>
  );
}

// --- The list ---

function IdeaList({ ideas, today, onOpen }: { ideas: TradeIdea[]; today: string; onOpen: (idea: TradeIdea) => void }) {
  if (ideas.length === 0) {
    return <p className="rounded-lg border border-dashed border-current/20 p-4 text-sm opacity-60">No Trade Ideas yet.</p>;
  }
  const groups = STATE_ORDER.map((s) => ({ state: s, ideas: ideas.filter((i) => effectiveState(i, today) === s) })).filter((g) => g.ideas.length > 0);
  return (
    <div className="space-y-6">
      {groups.map((g) => (
        <section key={g.state}>
          <h2 className="mb-3 text-lg font-semibold">
            {STATE_LABEL[g.state]} <span className="text-sm font-normal opacity-50">{g.ideas.length}</span>
          </h2>
          <div className="overflow-x-auto rounded-lg border border-current/10">
            <table className="w-full text-sm">
              <thead className="text-xs uppercase tracking-wide opacity-60">
                <tr>
                  {["Instrument", "Side", "Qty", "Entry", "Stop", "Target", "Act by", "Reason", "Changed"].map((h, i) => (
                    <th key={h} className={`px-3 py-2 font-medium ${i === 0 || i === 1 || i === 7 ? "text-left" : "text-right"}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-current/10">
                {g.ideas.map((i) => (
                  <tr key={i.id} className="hover:bg-current/5">
                    <td className="whitespace-nowrap px-3 py-2">
                      <button className="font-semibold underline-offset-2 hover:underline" onClick={() => onOpen(i)}>
                        {i.instrument.symbol}
                      </button>{" "}
                      <span className="text-xs opacity-50">{i.instrument.currency}</span>
                    </td>
                    <td className="px-3 py-2">{i.side === "buy" ? "Buy" : "Sell"}</td>
                    <td className="px-3 py-2 text-right">{i.quantity === null ? "—" : num(i.quantity, 0)}</td>
                    <td className="px-3 py-2 text-right">{i.entryLimit === null ? "—" : num(i.entryLimit)}</td>
                    <td className="px-3 py-2 text-right">{i.stopLevel === null ? "—" : num(i.stopLevel)}</td>
                    <td className="px-3 py-2 text-right">{i.targetLevel === null ? "—" : num(i.targetLevel)}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right">{i.actBy ?? "—"}</td>
                    <td className="max-w-72 truncate px-3 py-2 opacity-80">{i.reason || "—"}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right opacity-60">{new Date(i.updatedAt).toLocaleDateString("nl-BE")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}

function StateBadge({ state }: { state: IdeaState }) {
  const tone = state === "ready" ? "border-emerald-500/40" : state === "expired" ? "border-amber-500/40" : "border-current/20";
  return <span className={`rounded-full border px-2 py-0.5 text-xs uppercase tracking-wide ${tone}`}>{STATE_LABEL[state]}</span>;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs uppercase tracking-wide opacity-60">{label}</span>
      {children}
    </label>
  );
}

const input = "w-full rounded-md border border-current/20 bg-transparent px-3 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-[var(--series-1)]";
const button = "rounded-md border border-current/20 px-3 py-1.5 text-sm font-medium hover:bg-current/5 disabled:opacity-40";
const primary = "rounded-md border border-[var(--series-1)] bg-[var(--series-1)] px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40";
const chip = "inline-flex items-center gap-1 rounded-full border border-current/20 px-3 py-1 text-sm hover:bg-current/5";
