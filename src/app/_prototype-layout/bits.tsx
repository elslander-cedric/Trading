// PROTOTYPE: small display pieces shared by the layout variants. Throwaway.
import { money, num, pnlClass, signedMoney } from "@/lib/format";
import type { Position } from "@/lib/portfolio/model";

export const pct = (v: number, digits = 1, signed = false) =>
  new Intl.NumberFormat("nl-BE", {
    style: "percent",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    signDisplay: signed ? "exceptZero" : "auto",
  }).format(v);

export function Stat({ label, value, tone, big }: { label: string; value: string; tone?: number | null; big?: boolean }) {
  return (
    <div>
      <div className="text-xs uppercase tracking-wide opacity-60">{label}</div>
      <div className={`${big ? "text-4xl" : "text-xl"} mt-0.5 font-semibold ${tone === undefined ? "" : pnlClass(tone)}`}>{value}</div>
    </div>
  );
}

export function LoggedOut() {
  return (
    <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4">
      <p className="font-semibold">The Gateway Session is not logged in</p>
      <p className="mt-1 text-sm">Log in at https://localhost:5055 to see this prototype with your data.</p>
    </div>
  );
}

/** Dense one-line-per-position list with a weight bar. */
export function PositionList({ positions, total, base }: { positions: Position[]; total: number; base: string }) {
  return (
    <ul className="divide-y divide-current/10">
      {positions.map((p) => {
        const w = total ? p.baseMarketValue / total : 0;
        return (
          <li key={p.conid} className="grid grid-cols-[minmax(0,1fr)_7rem_6rem_6rem] items-center gap-3 py-2 text-sm">
            <div className="min-w-0">
              <div className="truncate font-medium">{p.symbol}</div>
              <div className="mt-1 h-1.5 rounded-full bg-[var(--grid)]/60">
                <div className="h-1.5 rounded-full bg-[var(--series-1)]" style={{ width: `${Math.min(100, w * 100 * 4)}%` }} />
              </div>
            </div>
            <div className="text-right">{money(p.baseMarketValue, base, 0)}</div>
            <div className={`text-right ${pnlClass(p.dailyPnl)}`}>{p.dailyPnl === null ? "—" : signedMoney(p.dailyPnl, p.currency)}</div>
            <div className={`text-right ${pnlClass(p.baseUnrealizedPnl)}`}>{signedMoney(p.baseUnrealizedPnl, base)}</div>
          </li>
        );
      })}
    </ul>
  );
}

export function PositionTable({ positions, base }: { positions: Position[]; base: string }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-xs uppercase tracking-wide opacity-60">
          <tr>
            {["Instrument", "Qty", "Price", "Avg", `Value ${base}`, "Today", `Unreal. ${base}`].map((h, i) => (
              <th key={h} className={`px-2 py-1.5 font-medium ${i ? "text-right" : "text-left"}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-current/10">
          {positions.map((p) => (
            <tr key={p.conid}>
              <td className="whitespace-nowrap px-2 py-1.5">
                {p.symbol} <span className="text-xs opacity-50">{p.currency}</span>
              </td>
              <td className="px-2 py-1.5 text-right">{num(p.quantity, 0)}</td>
              <td className="px-2 py-1.5 text-right">{num(p.marketPrice)}</td>
              <td className="px-2 py-1.5 text-right">{num(p.averagePrice)}</td>
              <td className="px-2 py-1.5 text-right">{money(p.baseMarketValue, base)}</td>
              <td className={`px-2 py-1.5 text-right ${pnlClass(p.dailyPnl)}`}>{p.dailyPnl === null ? "—" : signedMoney(p.dailyPnl, p.currency)}</td>
              <td className={`px-2 py-1.5 text-right ${pnlClass(p.baseUnrealizedPnl)}`}>{signedMoney(p.baseUnrealizedPnl, base)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AllocationBars({ slices }: { slices: { name: string; weight: number }[] }) {
  return (
    <ul className="space-y-1.5">
      {slices.map((s) => (
        <li key={s.name} className="text-sm">
          <div className="flex justify-between">
            <span>{s.name}</span>
            <span className="opacity-60">{pct(s.weight)}</span>
          </div>
          <div className="mt-0.5 h-1.5 rounded-full bg-[var(--grid)]/60">
            <div className="h-1.5 rounded-full bg-[var(--series-1)]" style={{ width: `${s.weight * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
