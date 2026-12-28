"use client";

import { Fragment, useState, useTransition } from "react";
import { removeResultsDateAction, saveResultsDateAction, type ResultsDateResult } from "@/app/results/actions";
import { formatResultsDate, inDays, SESSION_LABEL, type ResultsDate, type ResultsRow } from "@/lib/results/results";

const input = "rounded border border-current/20 bg-transparent px-2 py-1 text-sm";
const button = "rounded border border-current/20 px-2 py-1 text-xs hover:bg-current/5 disabled:opacity-40";

/** The list of upcoming results, soonest first, with a form per company to enter its date. */
export function ResultsPanel({ rows, today }: { rows: ResultsRow[]; today: string }) {
  const [editing, setEditing] = useState<number | null>(null);
  if (rows.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-current/20 p-4 text-sm opacity-60">
        No Stocks to follow: nothing in Positions, held Options or open Trade Ideas.
      </p>
    );
  }
  return (
    <div className="overflow-x-auto rounded-lg border border-current/10">
      <table className="w-full text-sm">
        <caption className="sr-only">Upcoming results, soonest first</caption>
        <thead className="text-left text-xs uppercase tracking-wide opacity-60">
          <tr>
            {["Date", "Company", "Listed for", "Source", ""].map((h) => (
              <th key={h} className="px-3 py-2 font-medium">
                {h || <span className="sr-only">Enter a date</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-current/10">
          {rows.map((r) => (
            <Fragment key={r.conid}>
              <tr className="align-top">
                <td className="px-3 py-2">{r.known ? <When date={r.known} today={today} /> : <span className="opacity-60">No date</span>}</td>
                <td className="px-3 py-2">
                  {r.symbol}
                  <div className="text-xs opacity-60">{r.name}</div>
                </td>
                <td className="px-3 py-2">{r.reasons.join(", ")}</td>
                <td className="px-3 py-2 text-xs">{r.known ? <Source known={r.known} other={r.other} /> : <span className="opacity-60">{r.reason}</span>}</td>
                <td className="px-3 py-2 text-right">
                  <button type="button" className={button} aria-expanded={editing === r.conid} onClick={() => setEditing(editing === r.conid ? null : r.conid)}>
                    {r.known?.status === "entered" ? "Change" : "Enter date"}
                    <span className="sr-only"> for {r.symbol}</span>
                  </button>
                </td>
              </tr>
              {editing === r.conid && (
                <tr>
                  <td colSpan={5} className="px-3 py-3">
                    <DateForm row={r} today={today} onClose={() => setEditing(null)} />
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function When({ date, today }: { date: ResultsDate; today: string }) {
  return (
    <>
      <span className="whitespace-nowrap">
        {date.status === "expected" && <span className="opacity-60">around </span>}
        {formatResultsDate(date.date)}
      </span>
      <div className="text-xs opacity-60">{[inDays(date.date, today), date.session && SESSION_LABEL[date.session], date.period].filter(Boolean).join(" · ")}</div>
    </>
  );
}

function Source({ known, other }: { known: ResultsDate; other: ResultsDate | null }) {
  const checked = new Date(known.checkedAt).toLocaleDateString("nl-BE");
  return (
    <>
      <span className={known.status === "entered" ? "font-medium" : ""}>{known.status === "entered" ? known.source : `Expected, ${known.source}`}</span>
      <div className="opacity-60">
        {known.status === "entered" ? `on ${checked}` : `checked ${checked}`}
        {known.url && (
          <>
            {" · "}
            <a href={known.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">
              company calendar
            </a>
          </>
        )}
      </div>
      {other && (
        <div className="text-amber-700 dark:text-amber-400">
          {other.source} has {formatResultsDate(other.date)}
        </div>
      )}
    </>
  );
}

function DateForm({ row, today, onClose }: { row: ResultsRow; today: string; onClose: () => void }) {
  const entered = row.known?.status === "entered" ? row.known : null;
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const run = (work: () => Promise<ResultsDateResult>) =>
    startTransition(async () => {
      const result = await work();
      if (result.ok) onClose();
      else setMessage(result.message);
    });
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        run(() => saveResultsDateAction(row.conid, { date: data.get("date"), session: data.get("session"), url: data.get("url") }));
      }}
    >
      <label className="text-xs">
        <span className="mb-1 block opacity-60">Date</span>
        <input name="date" type="date" required min={today} defaultValue={entered?.date} className={input} />
      </label>
      <label className="text-xs">
        <span className="mb-1 block opacity-60">Time</span>
        <select name="session" defaultValue={entered?.session ?? ""} className={input}>
          <option value="">Not known</option>
          <option value="before">Before market</option>
          <option value="during">During market hours</option>
          <option value="after">After market</option>
        </select>
      </label>
      <label className="grow text-xs">
        <span className="mb-1 block opacity-60">Link to the company&apos;s calendar (optional)</span>
        <input name="url" type="url" placeholder="https://" defaultValue={entered?.url ?? ""} className={`${input} w-full`} />
      </label>
      <button type="submit" disabled={pending} className={button}>
        Save
      </button>
      {entered && (
        <button type="button" disabled={pending} className={button} onClick={() => run(() => removeResultsDateAction(row.conid))}>
          Remove my date
        </button>
      )}
      <button type="button" disabled={pending} className={button} onClick={onClose}>
        Cancel
      </button>
      {message && (
        <p role="alert" className="w-full text-sm text-rose-600 dark:text-rose-400">
          {message}
        </p>
      )}
    </form>
  );
}
