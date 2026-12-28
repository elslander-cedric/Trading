"use server";

import { refresh } from "next/cache";
import { findUsResults, loadUsWeek, type FindResult, type UsWeek } from "@/lib/results/market-gather";
import { isWeek } from "@/lib/results/market";
import { parseEntered } from "@/lib/results/results";
import { removeEnteredDate, saveEnteredDate } from "@/lib/results/store";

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

/** One week of the US results calendar. `week` is its Monday. */
export async function usWeekAction(week: unknown): Promise<UsWeek> {
  const now = new Date();
  if (!isWeek(week, now.toISOString().slice(0, 10))) return { state: "error", message: "That week is outside the calendar." };
  return loadUsWeek(week);
}

/** The next date of one US ticker. */
export async function findUsResultsAction(ticker: unknown): Promise<FindResult> {
  const symbol = typeof ticker === "string" ? ticker.trim().toUpperCase().replace(" ", ".") : "";
  if (!/^[A-Z][A-Z0-9.-]{0,9}$/.test(symbol)) return { state: "error", message: "Type a US ticker, such as AAPL." };
  return findUsResults(symbol);
}
