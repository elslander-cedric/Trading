"use client";

import { useState, useTransition } from "react";
import { screenerAction, type ScreenerResult } from "@/app/ideas/actions";
import { num, pct, pnlClass } from "@/lib/format";
import { availabilityLabel, SCAN_MARKETS } from "@/lib/ideas/checklist";
import type { IdeaInstrument } from "@/lib/ideas/model";
import { SCREENER_PRESETS, type ScreenerPreset } from "@/lib/ideas/screener";

/** IBKR scanner presets as a way into a new Trade Idea. Lists facts only; it ranks nothing itself. */
export function ScreenerPanel({ onPick }: { onPick: (i: IdeaInstrument) => void }) {
  const [preset, setPreset] = useState<ScreenerPreset>("gainers");
  const [market, setMarket] = useState<keyof typeof SCAN_MARKETS>("US");
  const [minPrice, setMinPrice] = useState("5");
  const [minAvgVolume, setMinAvgVolume] = useState("100000");
  const [result, setResult] = useState<ScreenerResult | null>(null);
  const [pending, startTransition] = useTransition();

  const toNum = (s: string) => (s.trim() === "" ? null : Number(s.replace(",", ".")));
  const run = () =>
    startTransition(async () => {
      setResult(await screenerAction(preset, market, toNum(minPrice), toNum(minAvgVolume)));
    });

  return (
    <div>
      <p className="mb-2 text-xs uppercase tracking-wide opacity-60">Or screen a market</p>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
      >
        <Labeled label="Preset">
          <select className={input} value={preset} onChange={(e) => setPreset(e.target.value as ScreenerPreset)}>
            {Object.entries(SCREENER_PRESETS).map(([k, p]) => (
              <option key={k} value={k}>
                {p.label}
              </option>
            ))}
          </select>
        </Labeled>
        <Labeled label="Market">
          <select className={input} value={market} onChange={(e) => setMarket(e.target.value as keyof typeof SCAN_MARKETS)}>
            {Object.entries(SCAN_MARKETS).map(([k, m]) => (
              <option key={k} value={k}>
                {m.label}
              </option>
            ))}
          </select>
        </Labeled>
        <Labeled label="Min price">
          <input className={`${input} w-24`} inputMode="decimal" value={minPrice} onChange={(e) => setMinPrice(e.target.value)} />
        </Labeled>
        <Labeled label="Min avg volume">
          <input className={`${input} w-32`} inputMode="numeric" value={minAvgVolume} onChange={(e) => setMinAvgVolume(e.target.value)} />
        </Labeled>
        <button className={button} disabled={pending}>
          {pending ? "Scanning…" : "Run"}
        </button>
      </form>

      {result && !result.ok && <p className="mt-3 text-sm text-rose-600">{result.message}</p>}
      {result?.ok && result.rows.length === 0 && <p className="mt-3 text-sm opacity-70">The scanner returned no Stocks or ETFs.</p>}
      {result?.ok && result.rows.length > 0 && (
        <>
          <p className="mt-3 text-xs opacity-60">
            {result.rows.length} results from the IBKR scanner, in its order · prices {availabilityLabel(result.availability)}
            {!result.precise && " · IBKR says the ranking is not exact without a real-time subscription for this market"}
          </p>
          <div className="mt-1 max-h-80 overflow-auto rounded-lg border border-current/10">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-[var(--background)] text-xs uppercase tracking-wide opacity-60">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Instrument</th>
                  <th className="px-3 py-2 text-left font-medium">Type</th>
                  <th className="px-3 py-2 text-right font-medium">Last</th>
                  <th className="px-3 py-2 text-right font-medium">Today</th>
                  <th />
                </tr>
              </thead>
              <tbody className="divide-y divide-current/10">
                {result.rows.map((r) => (
                  <tr key={r.instrument.conid}>
                    <td className="px-3 py-2">
                      <span className="font-semibold">{r.instrument.symbol}</span>{" "}
                      <span className="text-xs opacity-60">{r.instrument.name}</span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-xs opacity-70">
                      {r.instrument.type} · {r.instrument.exchange}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right">
                      {r.last === null ? "—" : `${num(r.last)} ${r.instrument.currency}`}
                    </td>
                    <td className={`px-3 py-2 text-right ${pnlClass(r.changePct)}`}>{r.changePct === null ? "—" : pct(r.changePct, 1, true)}</td>
                    <td className="px-3 py-2 text-right">
                      <button className={button} onClick={() => onPick(r.instrument)}>
                        New idea
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs opacity-60">{label}</span>
      {children}
    </label>
  );
}

const input = "rounded-md border border-current/20 bg-transparent px-2 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-[var(--series-1)]";
const button = "rounded-md border border-current/20 px-3 py-1.5 text-sm font-medium hover:bg-current/5 disabled:opacity-40";
