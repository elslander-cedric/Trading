"use client";

import { useEffect, useRef, useState } from "react";
import { ownUsTickersAction, usMonthWeekAction } from "@/app/results/actions";
import { lastDay, loadOrder, monthOf, monthWeekDays, monthWeeks, ownFirst, weekdays, type MarketRow } from "@/lib/results/market";
import type { UsDay, UsWeek } from "@/lib/results/market-gather";
import { dayLabel, SESSION_GROUPS } from "./resultsShared";

const SHOWN_PER_CELL = 5;
/** Just over the minute Finnhub's request limit takes to clear and the server keeps a failed answer. */
const RETRY_MS = 61_000;

export type OwnTickers = { tickers: ReadonlySet<string>; notes: string[] };

type Props = {
  month: string;
  today: string;
  query: string;
  showAll: boolean;
  selected: string | null;
  onSelect: (date: string) => void;
  /** The ticker "Find next date" found. */
  highlight: string | null;
  own: OwnTickers;
  onOwn: (own: OwnTickers) => void;
};

/** One month of the US results calendar, with the selected day's companies below it. Give it the month as key: it loads once. */
export function ResultsMonth({ month, today, query, showAll, selected, onSelect, highlight, own, onOwn }: Props) {
  const [days, setDays] = useState<Record<string, UsDay>>({});
  const [namesMissing, setNamesMissing] = useState(false);
  const [noKey, setNoKey] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const list = useRef<HTMLElement>(null);

  // A week at a time, so the first rows can be read early and leaving the month stops the rest.
  useEffect(() => {
    let left = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    /** Returns whether some day hit Finnhub's request limit, or null when there is no point in going on. */
    const loadWeek = async (monday: string): Promise<boolean | null> => {
      const failed = (message: string): UsDay[] => monthWeekDays(month, monday, today).map((date) => ({ date, state: "error", message }));
      let answer: UsWeek;
      try {
        answer = await usMonthWeekAction(month, monday);
      } catch {
        answer = { state: "error", message: "The app's server did not answer." };
      }
      if (left) return null;
      if (answer.state === "noKey") {
        setNoKey(true);
        return null;
      }
      const loaded = answer.state === "ok" ? answer.days : failed(answer.message);
      setDays((d) => ({ ...d, ...Object.fromEntries(loaded.map((day) => [day.date, day])) }));
      if (answer.state === "ok" && !answer.hasNames) setNamesMissing(true);
      return loaded.some((d) => d.state === "error" && d.limited);
    };

    const loadOwn = async () => {
      try {
        const { tickers, notes } = await ownUsTickersAction();
        if (!left) onOwn({ tickers: new Set(tickers), notes });
      } catch {
        if (!left) onOwn({ tickers: new Set(), notes: ["The app's server did not answer."] });
      }
    };

    const load = async () => {
      const limited: string[] = [];
      for (const [i, monday] of loadOrder(month, today).entries()) {
        const hitLimit = await loadWeek(monday);
        if (hitLimit === null) return;
        if (hitLimit) limited.push(monday);
        if (i === 0) void loadOwn();
      }
      if (limited.length === 0) return;
      setRetrying(true);
      timer = setTimeout(async () => {
        for (const monday of limited) if ((await loadWeek(monday)) === null) return;
        setRetrying(false);
      }, RETRY_MS);
    };

    void load();
    return () => {
      left = true;
      clearTimeout(timer);
    };
  }, [month, today, onOwn]);

  if (noKey) return <p className="rounded-lg border border-dashed border-current/20 p-4 text-sm">This calendar needs a free Finnhub key: see docs/finnhub-setup.md.</p>;

  const rowsOf = (day: UsDay | undefined) => (day?.state === "ok" ? ownFirst(day.rows, query, showAll, own.tickers) : []);
  const select = (date: string) => {
    onSelect(date);
    list.current?.scrollIntoView({ block: "nearest" }); // its scroll margin keeps the first companies in view
  };

  return (
    <>
      <div className="grid grid-cols-5 gap-1 sm:gap-2">
        {["Mon", "Tue", "Wed", "Thu", "Fri"].map((d) => (
          <div key={d} className="px-1 text-xs uppercase tracking-wide opacity-60">
            {d}
          </div>
        ))}
        {monthWeeks(month).flatMap(weekdays).map((date) =>
          monthOf(date) !== month ? (
            <div key={date} />
          ) : (
            <Cell
              key={date}
              date={date}
              day={days[date]}
              rows={rowsOf(days[date])}
              today={today}
              own={own.tickers}
              selected={date === selected}
              onSelect={() => select(date)}
            />
          ),
        )}
      </div>
      <p role="status" className="mt-2 text-xs">
        {retrying && "Finnhub's request limit was reached. The missing days are tried once more in a minute."}
      </p>
      <section ref={list} aria-label="Companies on the selected day" className="mt-2 scroll-mb-64 rounded-lg border border-current/10 p-3">
        {selected ? (
          <DayList date={selected} day={days[selected]} rows={rowsOf(days[selected])} own={own.tickers} highlight={highlight} query={query} />
        ) : (
          <p className="text-sm opacity-60">Click a day to list its companies.</p>
        )}
      </section>
      <div className="mt-3 space-y-1 text-xs opacity-60">
        <p>
          Stocks in bold with a dot are in your Upcoming results on the Overview tab. The day shown here is always Finnhub&apos;s, even where you
          entered another date.
        </p>
        {own.notes.length > 0 && <p>Some of your own Stocks may not be marked. {own.notes.join(" ")}</p>}
        {namesMissing && <p>Finnhub&apos;s company names could not be loaded for every day, so some companies show and match by ticker only.</p>}
      </div>
    </>
  );
}

type CellProps = { date: string; day: UsDay | undefined; rows: MarketRow[]; today: string; own: ReadonlySet<string>; selected: boolean; onSelect: () => void };

function Cell({ date, day, rows, today, own, selected, onSelect }: CellProps) {
  const isToday = date === today;
  const number = <span className={`text-sm ${isToday ? "font-semibold text-[var(--series-1)]" : "opacity-60"}`}>{Number(date.slice(8))}</span>;
  if (date > lastDay(today)) {
    return (
      <div className="min-w-0 rounded-lg border border-dashed border-current/10 p-1.5 opacity-60 sm:min-h-36 sm:p-2">
        {number}
        <p className="text-xs">Not known yet</p>
      </div>
    );
  }
  const more = rows.length - SHOWN_PER_CELL;
  const summary = !day ? "loading" : day.state === "error" ? "could not be loaded" : `${rows.length} ${rows.length === 1 ? "company" : "companies"}`;
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={`${dayLabel(date, { weekday: "long", day: "numeric", month: "long" })}${isToday ? ", today" : ""}: ${summary}`}
      onClick={onSelect}
      className={`flex min-w-0 flex-col items-start rounded-lg border p-1.5 text-left hover:bg-current/5 sm:min-h-36 sm:p-2 ${
        selected ? "border-[var(--series-1)] ring-1 ring-[var(--series-1)]" : isToday ? "border-[var(--series-1)]" : "border-current/10"
      } ${date < today ? "opacity-60" : ""}`}
    >
      {number}
      {!day ? (
        <span className="text-xs opacity-60">…</span>
      ) : day.state === "error" ? (
        <span className="text-xs">
          <span className="sm:hidden">!</span>
          <span className="hidden sm:inline">Could not be loaded</span>
        </span>
      ) : (
        <>
          <span className="text-xs sm:hidden">{rows.length}</span>
          <span className="hidden w-full min-w-0 flex-col text-sm sm:flex">
            {rows.slice(0, SHOWN_PER_CELL).map((r) => (
              <span key={r.symbol} title={r.name ?? undefined} className="truncate">
                <Ticker symbol={r.symbol} own={own.has(r.symbol)} />
              </span>
            ))}
            {rows.length === 0 && <span className="text-xs opacity-60">None</span>}
            {more > 0 && <span className="mt-0.5 text-xs underline underline-offset-2">+{more} more</span>}
          </span>
        </>
      )}
    </button>
  );
}

function Ticker({ symbol, own }: { symbol: string; own: boolean }) {
  if (!own) return symbol;
  return (
    <span className="font-bold">
      <span aria-hidden className="mr-1 inline-block size-1.5 rounded-full bg-[var(--series-1)] align-middle" />
      {symbol}
      <span className="sr-only"> (one of yours)</span>
    </span>
  );
}

type DayListProps = { date: string; day: UsDay | undefined; rows: MarketRow[]; own: ReadonlySet<string>; highlight: string | null; query: string };

function DayList({ date, day, rows, own, highlight, query }: DayListProps) {
  const search = query.trim();
  const hidden = day?.state === "ok" ? day.rows.length - rows.length : 0;
  return (
    <>
      <h3 className="mb-3 text-sm font-semibold">
        {dayLabel(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
        {day?.state === "ok" && (
          <span className="ml-2 font-normal opacity-60">
            {rows.length} {rows.length === 1 ? "company" : "companies"}
            {search ? ` matching "${search}"` : hidden > 0 ? `, ${hidden} without an estimate hidden` : ""}
          </span>
        )}
      </h3>
      {!day ? (
        <p className="text-sm opacity-60">Loading from Finnhub…</p>
      ) : day.state === "error" ? (
        <p className="text-sm">{day.message}</p>
      ) : (
        <div className="grid gap-x-4 sm:grid-cols-[repeat(auto-fit,minmax(13rem,1fr))]">
          {SESSION_GROUPS.map(({ session, title }) => {
            const group = rows.filter((r) => r.session === session);
            return (
              group.length > 0 && (
                <div key={title} className="mb-3 min-w-0">
                  <h4 className="mb-1 text-xs uppercase tracking-wide opacity-60">
                    {title} ({group.length})
                  </h4>
                  <ul className="space-y-1 text-sm">
                    {group.map((r) => (
                      <li key={r.symbol} title={r.period ?? undefined} className={r.symbol === highlight ? "rounded bg-[var(--series-1)]/15 px-1 ring-1 ring-[var(--series-1)]" : ""}>
                        <Ticker symbol={r.symbol} own={own.has(r.symbol)} />
                        {r.published && <span className="ml-1 text-xs opacity-60">published</span>}
                        {r.name && <span className="block text-xs opacity-60">{r.name}</span>}
                      </li>
                    ))}
                  </ul>
                </div>
              )
            );
          })}
        </div>
      )}
    </>
  );
}
