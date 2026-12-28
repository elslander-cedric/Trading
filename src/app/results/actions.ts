"use server";

import { contractDetails } from "@/lib/backend/client";
import { toInstruments } from "@/lib/ideas/instruments";
import { loadOwnUsTickers } from "@/lib/results/load";
import { isMonth, isWeek, monthWeekDays, monthWeeks } from "@/lib/results/market";
import { findUsResults, loadUsDays, loadUsWeek, type FindResult, type UsWeek } from "@/lib/results/market-gather";
import { parseEntered } from "@/lib/results/results";
import { follow, removeEnteredDate, saveEnteredDate, unfollow } from "@/lib/results/store";
import { refresh } from "next/cache";

/** Server Actions for Results Dates. Any POST can reach them, so every input is checked here. */

export type ResultsDateResult = { ok: true } | { ok: false; message: string };

async function change(work: () => Promise<void>): Promise<ResultsDateResult> {
  try {
    await work();
    refresh();
    return { ok: true };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}

export async function saveResultsDateAction(conid: unknown, input: unknown): Promise<ResultsDateResult> {
  const now = new Date();
  const parsed = parseEntered(input, now.toISOString().slice(0, 10));
  if (!parsed.ok) return parsed;
  return change(() => saveEnteredDate(Number(conid), parsed.fields, now));
}

export async function removeResultsDateAction(conid: unknown): Promise<ResultsDateResult> {
  return change(() => removeEnteredDate(Number(conid)));
}

/** Follows a Stock's results. The Instrument is looked up again here rather than taken from the browser. */
export async function followAction(conid: unknown): Promise<ResultsDateResult> {
  const id = Number(conid);
  if (!Number.isSafeInteger(id) || id <= 0) return { ok: false, message: "Not a valid Stock." };
  return change(async () => {
    const [instrument] = toInstruments(await contractDetails([id]));
    if (instrument?.type !== "Stock") throw new Error("Only a Stock can be followed: ETFs publish no results.");
    await follow(instrument, new Date());
  });
}

export async function unfollowAction(conid: unknown): Promise<ResultsDateResult> {
  return change(() => unfollow(Number(conid)));
}

/** One week of the US results calendar. `week` is its Monday. */
export async function usWeekAction(week: unknown): Promise<UsWeek> {
  const now = new Date();
  if (!isWeek(week, now.toISOString().slice(0, 10))) return { state: "error", message: "That week is outside the calendar." };
  return loadUsWeek(week);
}

/** The days of one month that fall in one of its weeks. `week` is that week's Monday. */
export async function usMonthWeekAction(month: unknown, week: unknown): Promise<UsWeek> {
  const today = new Date().toISOString().slice(0, 10);
  if (!isMonth(month, today) || typeof week !== "string" || !monthWeeks(month).includes(week)) return { state: "error", message: "That month is outside the calendar." };
  return loadUsDays(monthWeekDays(month, week, today));
}

/** The tickers to mark as the user's own, and what is missing from them. */
export async function ownUsTickersAction(): Promise<{ tickers: string[]; notes: string[] }> {
  return loadOwnUsTickers();
}

/** The next date of one US ticker. */
export async function findUsResultsAction(ticker: unknown): Promise<FindResult> {
  const symbol = typeof ticker === "string" ? ticker.trim().toUpperCase().replace(" ", ".") : "";
  if (!/^[A-Z][A-Z0-9.-]{0,9}$/.test(symbol)) return { state: "error", message: "Type a US ticker, such as AAPL." };
  return findUsResults(symbol);
}
