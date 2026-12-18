import "server-only";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { currentYearRange, type FlexDay } from "../flex/flex";
import { FlexError, FlexPendingError, STATEMENT_NOT_AVAILABLE, fetchFlexReport, loadCurrentYear } from "../flex/load-flex";
import { trimDay } from "./trim";
import { dayTypePnl, type DayTypePnl } from "./type-pnl";

/**
 * The Account's daily history: past years from a local cache (.cache/flex/<year>.json,
 * gitignored), the current year from the 6-hourly Flex fetch. Missing past years are
 * fetched in the background, one at a time, so the page never waits for them.
 */

const CACHE_DIR = path.join(process.cwd(), ".cache", "flex");
/**
 * Bump when the cached shape changes, so old files are fetched again. An older file is still
 * shown until its year has been fetched again. 2: trades keep `taxes`, and Commission Details.
 * 3: cash transactions keep `description` and `issuerCountryCode`, and Transaction Fees.
 */
const CACHE_VERSION = 3;
/** IBKR serves the four previous calendar years plus the current one. */
const YEARS_BACK = 4;
/** Each fetch makes several requests; pausing keeps the backfill within 10 requests per minute. */
const PAUSE_BETWEEN_YEARS_MS = 30_000;
const ERROR_BACKOFF_MS = 10 * 60 * 1000;
const PENDING_BACKOFF_MS = 60 * 1000;

type YearFile = { version: number; year: number; fetchedAt: string; days: FlexDay[] };

export type HistoryResult =
  | {
      state: "ok";
      days: DayTypePnl[];
      fetchedAt: Date;
      stale: boolean;
      /** Past years still being fetched, and the last backfill error, if any. */
      backfill: { pending: number[]; error: string | null };
    }
  | { state: "not-configured" }
  | { state: "error"; message: string };

const store = globalThis as {
  __historyBackfill?: Promise<void>;
  __historyBackfillError?: { message: string; retryAt: number };
};

const fileOf = (year: number) => path.join(CACHE_DIR, `${year}.json`);

/** A cached year, and whether it is in the current shape; null when there is none. */
async function readYear(year: number): Promise<{ days: FlexDay[]; current: boolean } | null> {
  try {
    const file = JSON.parse(await readFile(fileOf(year), "utf8")) as YearFile;
    return { days: file.days, current: file.version === CACHE_VERSION };
  } catch {
    return null;
  }
}

async function writeYear(year: number, days: FlexDay[]): Promise<void> {
  await mkdir(CACHE_DIR, { recursive: true });
  const file: YearFile = { version: CACHE_VERSION, year, fetchedAt: new Date().toISOString(), days };
  await writeFile(fileOf(year), JSON.stringify(file));
}

/**
 * Fetches the missing years, newest first. A year IBKR has no statement for, or one without
 * days, ends the history: it and every older year are stored empty, so they are not asked again.
 */
async function backfill(missing: number[], oldest: number): Promise<void> {
  for (const [i, year] of missing.entries()) {
    if (i > 0) await new Promise((r) => setTimeout(r, PAUSE_BETWEEN_YEARS_MS));
    let days: FlexDay[];
    try {
      const report = await fetchFlexReport({ from: `${year}0101`, to: `${year}1231` });
      days = report.days.filter((d) => d.date.startsWith(String(year))).map(trimDay);
    } catch (error) {
      if (!(error instanceof FlexError && error.code === STATEMENT_NOT_AVAILABLE)) throw error;
      days = [];
    }
    await writeYear(year, days);
    if (days.length === 0) {
      for (let older = year - 1; older >= oldest; older--) await writeYear(older, []);
      return;
    }
  }
}

function startBackfill(missing: number[], oldest: number) {
  if (store.__historyBackfill) return;
  const lastError = store.__historyBackfillError;
  if (lastError && Date.now() < lastError.retryAt) return;
  store.__historyBackfill = backfill(missing, oldest)
    .then(() => {
      store.__historyBackfillError = undefined;
    })
    .catch((error) => {
      const message = error instanceof FlexError ? error.message : "Unexpected error fetching the history.";
      console.warn(`History backfill failed: ${message}`);
      const backoff = error instanceof FlexPendingError ? PENDING_BACKOFF_MS : ERROR_BACKOFF_MS;
      store.__historyBackfillError = { message, retryAt: Date.now() + backoff };
    })
    .finally(() => {
      store.__historyBackfill = undefined;
    });
}

export type HistoryDaysResult =
  | {
      state: "ok";
      /** Every day of the history, oldest first. */
      days: FlexDay[];
      /** The Account the Flex reports are for, from the current year's report. */
      accountId: string | null;
      fetchedAt: Date;
      stale: boolean;
      backfill: { pending: number[]; error: string | null };
    }
  | { state: "not-configured" }
  | { state: "error"; message: string };

export async function loadHistoryDays(): Promise<HistoryDaysResult> {
  const current = await loadCurrentYear();
  if (current.state !== "ok") return current;

  // The year the current report covers; on 1 January that is still last year.
  const thisYear = Number(currentYearRange(new Date()).from.slice(0, 4));
  const oldest = thisYear - YEARS_BACK;
  const years = Array.from({ length: YEARS_BACK }, (_, i) => thisYear - 1 - i); // newest first
  const cached = await Promise.all(years.map(readYear));
  const missing = years.filter((_, i) => cached[i] === null);
  // Older files with days are fetched again in the background, and shown until then.
  const outdated = years.filter((_, i) => cached[i] !== null && !cached[i]!.current && cached[i]!.days.length > 0);
  if (missing.length + outdated.length > 0) startBackfill([...missing, ...outdated].sort((a, b) => b - a), oldest);

  const pastDays = cached
    .flatMap((c) => (c === null ? [] : [c.days]))
    .reverse()
    .flat();
  return {
    state: "ok",
    days: [...pastDays, ...current.report.days],
    accountId: current.report.accountId,
    fetchedAt: current.fetchedAt,
    stale: current.stale,
    backfill: { pending: missing, error: store.__historyBackfillError?.message ?? null },
  };
}

export async function loadTypeHistory(): Promise<HistoryResult> {
  const history = await loadHistoryDays();
  if (history.state !== "ok") return history;
  return { ...history, days: history.days.map(dayTypePnl) };
}
