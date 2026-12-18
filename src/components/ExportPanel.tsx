"use client";

import { useState } from "react";
import { PeriodPicker } from "./PeriodPicker";
import type { CsvFormat } from "@/lib/export/csv";
import type { Period } from "@/lib/history/periods";

/** Download buttons for the Executions and Cash Movements of a year or a date range, as CSV. */

const KINDS = {
  executions: { label: "Executions", path: "/export/executions" },
  "cash-movements": { label: "Cash movements", path: "/export/cash-movements" },
};

const FORMATS: { id: CsvFormat; label: string; title: string }[] = [
  { id: "excel-be", label: "Excel (Belgium)", title: 'Separated by ";", decimal comma: opens directly in Excel on a Belgian system' },
  { id: "standard", label: "Standard CSV", title: 'Separated by ",", decimal point: for Google Sheets, Numbers or scripts' },
];

export function ExportPanel({
  years,
  today,
  kinds,
}: {
  /** The calendar years the history covers, newest first. */
  years: string[];
  today: string;
  kinds: (keyof typeof KINDS)[];
}) {
  const thisYear = today.slice(0, 4);
  const options: Period[] = [
    { id: "ytd", label: "This year", from: `${thisYear}-01-01`, to: today },
    ...years.filter((y) => y !== thisYear).map((y) => ({ id: y, label: y, from: `${y}-01-01`, to: `${y}-12-31` })),
    { id: "custom", label: "Dates…", from: "", to: "" },
  ];
  const [periodId, setPeriodId] = useState("ytd");
  const [from, setFrom] = useState(`${thisYear}-01-01`);
  const [to, setTo] = useState(today);
  const [format, setFormat] = useState<CsvFormat>("excel-be");

  const period = options.find((p) => p.id === periodId) ?? options[0];
  const range = period.id === "custom" ? { from, to } : { from: period.from, to: period.to };
  const valid = Boolean(range.from && range.to && range.from <= range.to);
  const href = (path: string) => `${path}?${new URLSearchParams({ ...range, format })}`;
  const input = "rounded-md border border-current/15 bg-transparent px-2 py-1 text-sm";

  return (
    <div className="space-y-3 rounded-lg border border-current/10 p-4">
      <h3 className="text-sm font-semibold">Download as CSV</h3>
      <PeriodPicker options={options} value={period.id} onChange={setPeriodId} />
      {period.id === "custom" && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <label className="flex items-center gap-2">
            From <input type="date" className={input} value={from} max={today} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="flex items-center gap-2">
            to <input type="date" className={input} value={to} max={today} onChange={(e) => setTo(e.target.value)} />
          </label>
        </div>
      )}
      <div role="radiogroup" aria-label="CSV format" className="flex flex-wrap gap-1">
        {FORMATS.map((f) => (
          <button
            key={f.id}
            role="radio"
            aria-checked={f.id === format}
            title={f.title}
            onClick={() => setFormat(f.id)}
            className={`rounded-md border px-3 py-1 text-xs ${f.id === format ? "border-current font-semibold" : "border-current/15 opacity-70 hover:opacity-100"}`}
          >
            {f.label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {kinds.map((k) =>
          valid ? (
            <a
              key={k}
              href={href(KINDS[k].path)}
              className="rounded-md border border-current/30 px-3 py-1.5 text-sm font-medium hover:bg-current/5"
            >
              {KINDS[k].label} CSV
            </a>
          ) : (
            <span key={k} className="rounded-md border border-current/10 px-3 py-1.5 text-sm opacity-40">
              {KINDS[k].label} CSV
            </span>
          ),
        )}
        <span className="text-xs opacity-60">
          {valid ? `${range.from} to ${range.to}` : "Pick a start date on or before the end date."}
        </span>
      </div>
    </div>
  );
}
