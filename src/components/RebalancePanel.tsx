"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import {
  GROUPS,
  applyOrders,
  mainHolding,
  plan,
  weights,
  type Group,
  type Holding,
  type RebalanceInput,
  type Rules,
  type Targets,
} from "@/lib/rebalance/rebalance";

type Props = {
  holdings: Holding[];
  cash: number;
  baseCurrency: string;
  excluded: { symbol: string; value: number }[];
};

type Settings = { targets: Targets; rules: Rules };

const STORAGE_KEY = "rebalance-settings-v1";
const STORAGE_EVENT = "rebalance-settings-changed";

const readSaved = () => localStorage.getItem(STORAGE_KEY);
function subscribe(onChange: () => void) {
  window.addEventListener(STORAGE_EVENT, onChange);
  window.addEventListener("storage", onChange); // other tabs
  return () => {
    window.removeEventListener(STORAGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}
const LABEL: Record<Group | "Cash", string> = { ETF: "ETFs", Stock: "Stocks", Cash: "Cash" };

/** Today's weights rounded to whole percents, so the first view proposes (almost) nothing. */
function currentAsTargets(input: Omit<RebalanceInput, "targets">): Targets {
  const w = weights({ ...input, targets: { ETF: 0, Stock: 0, Cash: 100 } });
  const ETF = Math.round(w.ETF * 100);
  const Stock = Math.round(w.Stock * 100);
  return { ETF, Stock, Cash: 100 - ETF - Stock };
}

export function RebalancePanel({ holdings, cash, baseCurrency, excluded }: Props) {
  const money = (v: number) => new Intl.NumberFormat("nl-BE", { style: "currency", currency: baseCurrency }).format(v);
  const pct = (v: number) => new Intl.NumberFormat("nl-BE", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(v);
  const qty = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(4).replace(/0+$/, ""));

  const defaults: Settings = useMemo(() => {
    const rules: Rules = { wholeShares: true, allowSells: false, minOrder: 250, spread: "main", main: {} };
    return { rules, targets: currentAsTargets({ cash, holdings, rules }) };
  }, [cash, holdings]);

  // Settings are personal and local: kept in this browser only.
  const saved = useSyncExternalStore(subscribe, readSaved, () => null);
  const settings: Settings = useMemo(() => {
    try {
      const parsed = saved ? (JSON.parse(saved) as Settings) : null;
      if (parsed?.targets && parsed?.rules) return { targets: parsed.targets, rules: { ...defaults.rules, ...parsed.rules } };
    } catch {
      /* corrupt settings: fall back to defaults */
    }
    return defaults;
  }, [saved, defaults]);

  const setSettings = useCallback(
    (update: Settings | ((s: Settings) => Settings)) => {
      const next = typeof update === "function" ? update(settings) : update;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new Event(STORAGE_EVENT));
    },
    [settings],
  );

  const input: RebalanceInput = { cash, holdings, ...settings };
  const now = weights(input);
  const result = plan(input);
  const after = result.error ? null : applyOrders(input, result.orders);
  const afterWeights = after ? weights(after) : null;
  const sum = settings.targets.ETF + settings.targets.Stock + settings.targets.Cash;

  const setTarget = (g: Group | "Cash", v: number) => setSettings((s) => ({ ...s, targets: { ...s.targets, [g]: v } }));
  const setRules = (r: Partial<Rules>) => setSettings((s) => ({ ...s, rules: { ...s.rules, ...r } }));

  return (
    <div className="space-y-8">
      <p className="rounded-lg border border-current/10 p-3 text-sm opacity-80">
        Suggestions only: the app is read-only and never places orders. Prices are the last known ones; check them before trading.
      </p>

      <div className="grid gap-8 lg:grid-cols-2">
        <section>
          <h2 className="mb-3 text-lg font-semibold">Targets</h2>
          <div className="space-y-4">
            {(["ETF", "Stock", "Cash"] as const).map((g) => (
              <div key={g}>
                <div className="flex items-center justify-between gap-3 text-sm">
                  <label htmlFor={`target-${g}`} className="font-medium">
                    {LABEL[g]}
                  </label>
                  <span className="opacity-60">now {pct(now[g])}</span>
                  <span className="flex items-center gap-1">
                    <input
                      id={`target-${g}`}
                      type="number"
                      min={0}
                      max={100}
                      step={1}
                      value={settings.targets[g]}
                      onChange={(e) => setTarget(g, Number(e.target.value))}
                      className="w-16 rounded border border-current/20 bg-transparent px-2 py-1 text-right"
                    />
                    %
                  </span>
                </div>
                <div className="relative mt-1.5 h-2 rounded-full bg-[var(--grid)]/60" aria-hidden>
                  <div className="h-2 rounded-full bg-[var(--series-1)]" style={{ width: `${Math.min(100, now[g] * 100)}%` }} />
                  <div className="absolute -top-1 h-4 w-0.5 bg-[var(--foreground)]" style={{ left: `${Math.min(100, settings.targets[g])}%` }} />
                </div>
              </div>
            ))}
            <p className={`text-sm ${Math.abs(sum - 100) > 0.001 ? "font-semibold text-rose-600 dark:text-rose-400" : "opacity-60"}`}>
              Total {sum}% · bar = now, tick = target
            </p>
          </div>

          <h2 className="mb-3 mt-8 text-lg font-semibold">Rules</h2>
          <div className="space-y-3 text-sm">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={settings.rules.wholeShares} onChange={(e) => setRules({ wholeShares: e.target.checked })} />
              Whole shares only
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={settings.rules.allowSells} onChange={(e) => setRules({ allowSells: e.target.checked })} />
              Allow selling
            </label>
            <label className="flex items-center gap-2">
              Minimum order
              <input
                type="number"
                min={0}
                step={50}
                value={settings.rules.minOrder}
                onChange={(e) => setRules({ minOrder: Number(e.target.value) })}
                className="w-20 rounded border border-current/20 bg-transparent px-2 py-1 text-right"
              />
              {baseCurrency}
            </label>
            <label className="flex items-center gap-2">
              Buy within a group:
              <select
                value={settings.rules.spread}
                onChange={(e) => setRules({ spread: e.target.value as Rules["spread"] })}
                className="rounded border border-current/20 bg-transparent px-2 py-1"
              >
                <option value="main">only its main holding</option>
                <option value="proportional">spread over its holdings</option>
              </select>
            </label>
            {settings.rules.spread === "main" &&
              GROUPS.map((g) => {
                const members = holdings.filter((h) => h.group === g);
                if (members.length === 0) return null;
                return (
                  <label key={g} className="flex items-center gap-2">
                    Main {LABEL[g]} holding:
                    <select
                      value={mainHolding(input, g)?.id}
                      onChange={(e) => setRules({ main: { ...settings.rules.main, [g]: Number(e.target.value) } })}
                      className="rounded border border-current/20 bg-transparent px-2 py-1"
                    >
                      {members.map((h) => (
                        <option key={h.id} value={h.id}>
                          {h.symbol}
                        </option>
                      ))}
                    </select>
                  </label>
                );
              })}
            <button
              onClick={() => {
                localStorage.removeItem(STORAGE_KEY);
                window.dispatchEvent(new Event(STORAGE_EVENT));
              }} className="rounded border border-current/20 px-3 py-1 hover:border-[var(--series-1)]">
              Reset to today&apos;s weights and default rules
            </button>
          </div>
        </section>

        <section>
          <h2 className="mb-3 text-lg font-semibold">Proposed trades</h2>
          {result.error ? (
            <p className="font-semibold text-rose-600 dark:text-rose-400">{result.error} No trades proposed.</p>
          ) : result.orders.length === 0 ? (
            <p className="text-sm opacity-60">No trades needed under these targets and rules.</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-current/10">
              <table className="w-full text-sm">
                <thead className="text-xs uppercase tracking-wide opacity-60">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium">Action</th>
                    <th className="px-3 py-2 text-left font-medium">Holding</th>
                    <th className="px-3 py-2 text-right font-medium">Shares</th>
                    <th className="px-3 py-2 text-right font-medium">≈ Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-current/10">
                  {result.orders.map((o) => (
                    <tr key={`${o.side}-${o.id}`}>
                      <td className="px-3 py-2 font-semibold">{o.side === "buy" ? "Buy" : "Sell"}</td>
                      <td className="px-3 py-2">
                        {o.symbol} <span className="text-xs opacity-50">{LABEL[o.group]}</span>
                      </td>
                      <td className="px-3 py-2 text-right">{qty(o.shares)}</td>
                      <td className="px-3 py-2 text-right">{money(o.value)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {result.skipped.length > 0 && (
            <>
              <h3 className="mb-1 mt-4 text-sm font-medium">Not proposed</h3>
              <ul className="list-disc pl-5 text-sm">
                {result.skipped.map((s) => (
                  <li key={`${s.side}-${s.id}`}>
                    {s.side === "buy" ? "Buy" : "Sell"} {s.symbol}: {s.reason}
                  </li>
                ))}
              </ul>
            </>
          )}

          {result.notes.length > 0 && (
            <ul className="mt-4 list-disc pl-5 text-sm opacity-70">
              {result.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          )}

          {afterWeights && after && (
            <p className="mt-4 text-sm">
              <span className="font-medium">After these trades:</span> ETFs {pct(afterWeights.ETF)} · Stocks {pct(afterWeights.Stock)} · Cash{" "}
              {pct(afterWeights.Cash)} <span className="opacity-60">({money(after.cash)} cash left)</span>
            </p>
          )}

          {excluded.length > 0 && (
            <p className="mt-4 text-xs opacity-60">
              Not included: {excluded.map((x) => `${x.symbol} (${money(x.value)})`).join(", ")}. Options and short positions are left out of rebalancing.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
