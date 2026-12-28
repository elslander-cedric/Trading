"use server";

import { refresh } from "next/cache";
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
