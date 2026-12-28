import "server-only";
import { activePause, isRefusal, startPause } from "./flex-pause";
import { buildYearToDate, currentYearRange, parseFlexReply, type FlexDay, type FlexStatement, type YearToDate } from "./flex";

/**
 * Fetches the Activity Flex Query through IBKR's Flex Web Service.
 * The current year is fetched every 6 hours and shared by the Income tab and the history;
 * past years are fetched once, with a date range, by the history loader.
 * The token is a secret: it is read from .env.local, sent only to IBKR, and never logged.
 */

const BASE = "https://ndcdyn.interactivebrokers.com/AccountManagement/FlexWebService";
const VERSION = "3";
const TTL_MS = 6 * 60 * 60 * 1000; // Flex data changes once a day.
const POLL_DELAY_MS = 5_000; // Keeps one fetch within IBKR's 10 requests per minute.
const MAX_POLLS = 30; // A full year with daily breakout can take IBKR over a minute.
/** After a failure, wait before asking again. A refusal of the token or query waits longer: see flex-pause.ts. */
const ERROR_BACKOFF_MS = 10 * 60 * 1000;
/** A report that was still being generated is not a failure; ask again soon. */
const PENDING_BACKOFF_MS = 60 * 1000;
/** Codes IBKR documents as "try again shortly". */
const RETRYABLE = new Set([1001, 1004, 1005, 1006, 1007, 1008, 1009, 1019, 1021]);

export type FlexReport = { statement: FlexStatement; days: FlexDay[]; accountId: string | null };

export type CurrentYearResult =
  | { state: "ok"; report: FlexReport; fetchedAt: Date; stale: boolean }
  | { state: "not-configured" }
  | { state: "error"; message: string };

export type FlexResult =
  | { state: "ok"; ytd: YearToDate; fetchedAt: Date; stale: boolean }
  | { state: "not-configured" }
  | { state: "error"; message: string };

export class FlexError extends Error {
  constructor(
    message: string,
    /** IBKR's error code, when IBKR sent one. */
    readonly code?: number,
  ) {
    super(message);
  }
}
/** IBKR's answer for a period it has no statement for, such as one beyond its history. */
export const STATEMENT_NOT_AVAILABLE = 1003;
/** IBKR was still generating the report when the app stopped polling. */
export class FlexPendingError extends FlexError {}

type Cached = { report: FlexReport; fetchedAt: Date };
const store = globalThis as {
  __flexReportCache?: Cached;
  __flexInflight?: Promise<void>;
  __flexLastError?: { message: string; retryAt: number };
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function flexCredentials(): { token: string; queryId: string } | null {
  const token = process.env.IBKR_FLEX_TOKEN?.trim();
  const queryId = process.env.IBKR_FLEX_QUERY_ID?.trim();
  return token && queryId ? { token, queryId } : null;
}

async function call(endpoint: "SendRequest" | "GetStatement", token: string, params: Record<string, string>): Promise<string> {
  const url = new URL(`${BASE}/${endpoint}`);
  url.search = new URLSearchParams({ t: token, v: VERSION, ...params }).toString();
  let response: Response;
  try {
    response = await fetch(url, { headers: { "User-Agent": "trading-app" }, signal: AbortSignal.timeout(60_000) });
  } catch {
    // Deliberately not including the error: its message could contain the URL, and so the token.
    throw new FlexError(`Could not reach the IBKR Flex Web Service (${endpoint}).`);
  }
  if (!response.ok) throw new FlexError(`IBKR Flex Web Service ${endpoint} returned HTTP ${response.status}.`);
  return response.text();
}

/** One report. `range` is `{ from, to }` as YYYYMMDD; it overrides the query's saved period. */
export async function fetchFlexReport(range?: { from: string; to: string }): Promise<FlexReport> {
  const credentials = flexCredentials();
  if (!credentials) throw new FlexError("Flex is not configured.");
  const pause = await activePause(credentials);
  if (pause) throw new FlexError(pause.message, pause.code);
  try {
    return await requestReport(credentials, range);
  } catch (error) {
    if (!(error instanceof FlexError && isRefusal(error.code))) throw error;
    await startPause(credentials, error.code, error.message);
    // Say until when the app waits, from the first time the refusal is shown.
    throw new FlexError((await activePause(credentials))?.message ?? error.message, error.code);
  }
}

async function requestReport({ token, queryId }: { token: string; queryId: string }, range?: { from: string; to: string }): Promise<FlexReport> {
  const sent = parseFlexReply(
    await call("SendRequest", token, { q: queryId, ...(range ? { fd: range.from, td: range.to } : {}) }),
  );
  if (sent.kind === "error") throw new FlexError(`IBKR error ${sent.code}: ${sent.message}`, sent.code);
  if (sent.kind !== "reference") throw new FlexError("IBKR returned a report where a reference code was expected.");

  for (let attempt = 0; attempt < MAX_POLLS; attempt++) {
    await sleep(POLL_DELAY_MS);
    const reply = parseFlexReply(await call("GetStatement", token, { q: sent.referenceCode }));
    if (reply.kind === "report") return { statement: reply.statement, days: reply.days, accountId: reply.accountId };
    if (reply.kind === "error" && !RETRYABLE.has(reply.code)) {
      throw new FlexError(`IBKR error ${reply.code}: ${reply.message}`, reply.code);
    }
  }
  throw new FlexPendingError(`The Flex report was still being generated after ${(MAX_POLLS * POLL_DELAY_MS) / 1000} seconds. It will be retried on a later refresh.`);
}

/** The current year to date, cached for 6 hours. */
export async function loadCurrentYear(): Promise<CurrentYearResult> {
  if (!flexCredentials()) return { state: "not-configured" };

  const hit = store.__flexReportCache;
  if (hit && Date.now() - hit.fetchedAt.getTime() < TTL_MS) return { state: "ok", ...hit, stale: false };

  const lastError = store.__flexLastError;
  if (lastError && Date.now() < lastError.retryAt) {
    return hit ? { state: "ok", ...hit, stale: true } : { state: "error", message: lastError.message };
  }

  // Every part of the page waits for the same fetch, which also records and logs its outcome once.
  store.__flexInflight ??= fetchFlexReport(currentYearRange(new Date()))
    .then(
      (report) => {
        store.__flexReportCache = { report, fetchedAt: new Date() };
        store.__flexLastError = undefined;
      },
      (error) => {
        const reason = error instanceof FlexError ? error.message : "Unexpected error reading the Flex report.";
        console.warn(`Flex refresh failed: ${reason}`);
        const retryAt = Date.now() + (error instanceof FlexPendingError ? PENDING_BACKOFF_MS : ERROR_BACKOFF_MS);
        // A refusal and a pending report already say when the app asks again.
        const saysWhen = error instanceof FlexPendingError || (error instanceof FlexError && isRefusal(error.code));
        const at = new Date(retryAt).toLocaleTimeString("nl-BE", { hour: "2-digit", minute: "2-digit" });
        store.__flexLastError = { message: saysWhen ? reason : `${reason} The app asks again after ${at}.`, retryAt };
      },
    )
    .finally(() => {
      store.__flexInflight = undefined;
    });
  await store.__flexInflight;

  const latest = store.__flexReportCache;
  const failed = store.__flexLastError;
  if (latest) return { state: "ok", ...latest, stale: failed !== undefined };
  return { state: "error", message: failed?.message ?? "Unexpected error reading the Flex report." };
}

export async function loadYearToDate(): Promise<FlexResult> {
  const result = await loadCurrentYear();
  if (result.state !== "ok") return result;
  return { state: "ok", ytd: buildYearToDate(result.report.statement), fetchedAt: result.fetchedAt, stale: result.stale };
}
