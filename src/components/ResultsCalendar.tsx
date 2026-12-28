"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { findUsResultsAction, usWeekAction } from "@/app/results/actions";
import { addDays, addMonths, filterDay, firstWeek, lastDay, lastWeek, monthOf, startDay, weekdays, type MarketRow } from "@/lib/results/market";
import type { UsDay, UsWeek } from "@/lib/results/market-gather";
import { formatResultsDate, HORIZON_DAYS } from "@/lib/results/results";
import { ResultsMonth, type OwnTickers } from "./ResultsMonth";
import { dayLabel, SESSION_GROUPS } from "./resultsShared";

const SHOWN_PER_DAY = 20;
const toggle = "border border-current/20 px-3 py-1 text-sm hover:bg-current/5 disabled:opacity-40 aria-pressed:bg-current/10 aria-pressed:font-medium";
const button = "rounded border border-current/20 px-3 py-1 text-sm hover:bg-current/5 disabled:opacity-40";

/** Results tab: when US companies are expected to publish results, by month or by week. Loads once the tab is first shown. */
export function ResultsCalendar() {
  const root = useRef<HTMLElement>(null);
  const [today, setToday] = useState<string | null>(null);
  const [view, setView] = useState<"month" | "week">("month");
  const [month, setMonth] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [own, setOwn] = useState<OwnTickers>({ tickers: new Set(), notes: [] });
  const [monday, setMonday] = useState<string | null>(null);
  const [week, setWeek] = useState<UsWeek | null>(null);
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [finding, setFinding] = useState(false);
  const wanted = useRef<string | null>(null);

  const open = useCallback(async (target: string) => {
    wanted.current = target;
    setMonday(target);
    setWeek(null);
    let result: UsWeek;
    try {
      result = await usWeekAction(target);
    } catch {
      result = { state: "error", message: "The app's server did not answer." };
    }
    if (wanted.current === target) setWeek(result); // a later click may have asked for another week
  }, []);

  const openMonth = (target: string, now: string) => {
    setMonth(target);
    setSelected(target === monthOf(startDay(now)) ? startDay(now) : null);
  };

  /** The week view opens on the week of the day selected in the month, as far as it reaches. */
  const showWeek = () => {
    if (!today) return;
    const week = firstWeek(selected ?? (month ? `${month}-01` : today));
    const target = week < firstWeek(today) ? firstWeek(today) : week > lastWeek(today) ? lastWeek(today) : week;
    setView("week");
    void open(target);
  };

  // Every tab is rendered hidden, so wait until this one is on screen before asking Finnhub.
  useEffect(() => {
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      observer.disconnect();
      const now = new Date().toISOString().slice(0, 10);
      setToday(now);
      setMonth(monthOf(startDay(now)));
      setSelected(startDay(now));
    });
    if (root.current) observer.observe(root.current);
    return () => observer.disconnect();
  }, []);

  const find = async (e: FormEvent) => {
    e.preventDefault();
    if (!today) return;
    setMessage(null);
    setFinding(true);
    try {
      const r = await findUsResultsAction(query);
      if (r.state === "found") {
        setQuery(r.symbol);
        const isWeekday = weekdays(firstWeek(r.date)).includes(r.date);
        setMessage(`${r.symbol}: expected around ${formatResultsDate(r.date)}${isWeekday ? "" : ", a weekend day, which the calendar leaves out"}.`);
        setHighlight(r.symbol);
        setMonth(monthOf(r.date));
        setSelected(isWeekday ? r.date : null);
        const target = firstWeek(r.date);
        if (view === "week" && target !== monday && target <= lastWeek(today)) void open(target);
      } else if (r.state === "none") setMessage(`Finnhub lists no date for ${r.symbol} in the next ${HORIZON_DAYS} days.`);
      else setMessage(r.state === "noKey" ? "Finnhub is not set up (docs/finnhub-setup.md)." : r.message);
    } catch {
      setMessage("The app's server did not answer.");
    } finally {
      setFinding(false);
    }
  };

  return (
    <section ref={root}>
      <h2 className="mb-3 flex flex-wrap items-baseline gap-x-3 text-lg font-semibold">
        US results calendar
        {view === "month" && month && <span className="text-sm font-normal opacity-60">{dayLabel(`${month}-01`, { month: "long", year: "numeric" })}</span>}
        {view === "week" && monday && (
          <span className="text-sm font-normal opacity-60">
            {dayLabel(monday, { day: "numeric", month: "long" })} to {dayLabel(addDays(monday, 4), { day: "numeric", month: "long", year: "numeric" })}
          </span>
        )}
      </h2>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div role="group" aria-label="View" className="mr-2 flex">
          <button type="button" aria-pressed={view === "month"} className={`${toggle} rounded-l`} onClick={() => setView("month")}>
            Month
          </button>
          <button type="button" aria-pressed={view === "week"} className={`${toggle} -ml-px rounded-r`} disabled={!today} onClick={() => view !== "week" && showWeek()}>
            Week
          </button>
        </div>
        {view === "month" ? (
          <>
            <button type="button" className={button} disabled={!today || !month || month <= monthOf(startDay(today))} onClick={() => openMonth(addMonths(month!, -1), today!)}>
              Previous month
            </button>
            <button type="button" className={button} disabled={!today || month === monthOf(startDay(today))} onClick={() => openMonth(monthOf(startDay(today!)), today!)}>
              This month
            </button>
            <button type="button" className={button} disabled={!today || !month || month >= monthOf(lastDay(today))} onClick={() => openMonth(addMonths(month!, 1), today!)}>
              Next month
            </button>
          </>
        ) : (
          <>
            <button type="button" className={button} disabled={!today || !monday || monday <= firstWeek(today)} onClick={() => void open(addDays(monday!, -7))}>
              Previous week
            </button>
            <button type="button" className={button} disabled={!today || monday === firstWeek(today)} onClick={() => void open(firstWeek(today!))}>
              This week
            </button>
            <button type="button" className={button} disabled={!today || !monday || monday >= lastWeek(today)} onClick={() => void open(addDays(monday!, 7))}>
              Next week
            </button>
          </>
        )}
        <form className="flex flex-wrap items-center gap-2 sm:ml-auto" onSubmit={find}>
          <label className="sr-only" htmlFor="results-search">
            Ticker or company name
          </label>
          <input
            id="results-search"
            type="search"
            value={query}
            placeholder="Ticker or company name"
            onChange={(e) => {
              setQuery(e.target.value);
              setMessage(null);
              setHighlight(null);
            }}
            className="rounded border border-current/20 bg-transparent px-2 py-1 text-sm"
          />
          <button type="submit" className={button} disabled={!today || finding || !query.trim()}>
            Find next date
          </button>
        </form>
      </div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
          Include companies without an analyst estimate (mostly very small)
        </label>
        <p role="status">{message}</p>
      </div>

      {view === "month" ? (
        month &&
        today && (
          <ResultsMonth
            key={month}
            month={month}
            today={today}
            query={query}
            showAll={showAll}
            selected={selected}
            onSelect={setSelected}
            highlight={highlight}
            own={own}
            onOwn={setOwn}
          />
        )
      ) : week === null ? (
        <p className="opacity-60">Loading the week from Finnhub…</p>
      ) : week.state !== "ok" ? (
        <p className="rounded-lg border border-dashed border-current/20 p-4 text-sm">
          {week.state === "noKey" ? "This calendar needs a free Finnhub key: see docs/finnhub-setup.md." : week.message}
        </p>
      ) : (
        <div className="grid gap-3 md:grid-cols-5">
          {week.days.map((d) => (
            <Day key={`${d.date}-${query}-${showAll}`} day={d} query={query} showAll={showAll} isToday={d.date === today} />
          ))}
        </div>
      )}
      <p className="mt-3 text-xs opacity-60">
        Dates are Finnhub&apos;s and only expected: it doesn&apos;t say which ones the company has confirmed, and they can still move. US listings
        only. Companies with the largest expected revenue come first, as a rough order by size.
        {view === "week" && week?.state === "ok" && !week.hasNames && " Finnhub's company names could not be loaded, so only tickers are shown and searched."}
      </p>
      <p className="mt-1 text-xs opacity-60">
        To check a date by hand:{" "}
        <a href="https://www.earningswhispers.com/calendar" target="_blank" rel="noreferrer" className="underline underline-offset-2">
          open Earnings Whispers
        </a>
        , where you can hide unconfirmed dates. The app takes nothing from that site.
      </p>
    </section>
  );
}

function Day({ day, query, showAll, isToday }: { day: UsDay; query: string; showAll: boolean; isToday: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const matches = day.state === "ok" ? filterDay(day.rows, query, showAll) : [];
  const shown = expanded ? matches : matches.slice(0, SHOWN_PER_DAY);
  return (
    <section className={`min-w-0 rounded-lg border p-3 ${isToday ? "border-[var(--series-1)]" : "border-current/10"}`}>
      <h3 className="mb-2 text-sm font-semibold">
        {dayLabel(day.date, { weekday: "short", day: "numeric", month: "short" })}
        <span className="ml-2 font-normal opacity-60">{isToday ? "today" : ""}</span>
      </h3>
      {day.state === "error" ? (
        <p className="text-xs">{day.message}</p>
      ) : matches.length === 0 ? (
        <p className="text-xs opacity-60">
          {query.trim() ? "No match" : day.rows.length > 0 ? `Only ${day.rows.length} without an estimate` : "None listed"}
        </p>
      ) : (
        <>
          {SESSION_GROUPS.map(({ session, title }) => (
            <Group key={title} title={title} rows={shown.filter((r) => r.session === session)} />
          ))}
          {matches.length > SHOWN_PER_DAY && (
            <button type="button" className="mt-1 text-xs underline underline-offset-2" onClick={() => setExpanded(!expanded)}>
              {expanded ? "Show fewer" : `Show all ${matches.length}`}
            </button>
          )}
        </>
      )}
    </section>
  );
}

function Group({ title, rows }: { title: string; rows: MarketRow[] }) {
  if (rows.length === 0) return null;
  return (
    <div className="mb-3">
      <h4 className="mb-1 text-xs uppercase tracking-wide opacity-60">{title}</h4>
      <ul className="space-y-1 text-sm">
        {rows.map((r) => (
          <li key={r.symbol} title={[r.name, r.period].filter(Boolean).join(" · ")}>
            <span className="font-medium">{r.symbol}</span>
            {r.published && <span className="ml-1 text-xs opacity-60">published</span>}
            {r.name && <span className="block truncate text-xs opacity-60">{r.name}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
