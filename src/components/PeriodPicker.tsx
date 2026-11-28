"use client";

import type { Period } from "@/lib/history/periods";

/** One row of period buttons; the chosen one is outlined. */
export function PeriodPicker({ options, value, onChange }: { options: Period[]; value: string; onChange: (id: string) => void }) {
  return (
    <div role="radiogroup" aria-label="Period" className="flex flex-wrap gap-1">
      {options.map((p) => (
        <button
          key={p.id}
          role="radio"
          aria-checked={p.id === value}
          onClick={() => onChange(p.id)}
          className={`rounded-md border px-3 py-1 text-sm ${p.id === value ? "border-current font-semibold" : "border-current/15 opacity-70 hover:opacity-100"}`}
        >
          {p.label}
        </button>
      ))}
    </div>
  );
}
