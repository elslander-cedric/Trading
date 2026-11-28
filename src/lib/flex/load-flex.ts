import "server-only";
import { buildYearToDate, parseFlexReply, type YearToDate } from "./flex";

/**
 * Fetches the year-to-date Activity Flex Query through IBKR's Flex Web Service.
 * The token is a secret: it is read from .env.local, sent only to IBKR, and never logged.
 */

const BASE = "https://ndcdyn.interactivebrokers.com/AccountManagement/FlexWebService";
const VERSION = "3";
const TTL_MS = 6 * 60 * 60 * 1000; // Flex data changes once a day.
const POLL_DELAY_MS = 5_000; // Keeps one fetch within IBKR's 10 requests per minute.
const MAX_POLLS = 8;
/** After a failure, wait before asking again: repeated failures can lock the token (error 1025). */
const ERROR_BACKOFF_MS = 10 * 60 * 1000;
/** Codes IBKR documents as "try again shortly". */
const RETRYABLE = new Set([1001, 1004, 1005, 1006, 1007, 1008, 1009, 1019, 1021]);

export type FlexResult =
  | { state: "ok"; ytd: YearToDate; fetchedAt: Date; stale: boolean }
  | { state: "not-configured" }
  | { state: "error"; message: string };

class FlexError extends Error {}

type Cached = { ytd: YearToDate; fetchedAt: Date };
const store = globalThis as {
  __flexCache?: Cached;
  __flexInflight?: Promise<YearToDate>;
  __flexLastError?: { message: string; at: number };
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function call(endpoint: "SendRequest" | "GetStatement", token: string, q: string): Promise<string> {
  const url = new URL(`${BASE}/${endpoint}`);
  url.search = new URLSearchParams({ t: token, q, v: VERSION }).toString();
  let response: Response;
  try {
    response = await fetch(url, { headers: { "User-Agent": "trading-app" }, signal: AbortSignal.timeout(30_000) });
  } catch {
    // Deliberately not including the error: its message could contain the URL, and so the token.
    throw new FlexError(`Could not reach the IBKR Flex Web Service (${endpoint}).`);
  }
  if (!response.ok) throw new FlexError(`IBKR Flex Web Service ${endpoint} returned HTTP ${response.status}.`);
  return response.text();
}

async function fetchYearToDate(token: string, queryId: string): Promise<YearToDate> {
  const sent = parseFlexReply(await call("SendRequest", token, queryId));
  if (sent.kind === "error") throw new FlexError(`IBKR error ${sent.code}: ${sent.message}`);
  if (sent.kind !== "reference") throw new FlexError("IBKR returned a report where a reference code was expected.");

  for (let attempt = 0; attempt < MAX_POLLS; attempt++) {
    await sleep(POLL_DELAY_MS);
    const reply = parseFlexReply(await call("GetStatement", token, sent.referenceCode));
    if (reply.kind === "report") return buildYearToDate(reply.statement);
    if (reply.kind === "error" && !RETRYABLE.has(reply.code)) {
      throw new FlexError(`IBKR error ${reply.code}: ${reply.message}`);
    }
  }
  throw new FlexError("The Flex report was still being generated after 40 seconds. It will be retried on a later refresh.");
}

export async function loadYearToDate(): Promise<FlexResult> {
  const token = process.env.IBKR_FLEX_TOKEN?.trim();
  const queryId = process.env.IBKR_FLEX_QUERY_ID?.trim();
  if (!token || !queryId) return { state: "not-configured" };

  const hit = store.__flexCache;
  if (hit && Date.now() - hit.fetchedAt.getTime() < TTL_MS) return { state: "ok", ...hit, stale: false };

  const lastError = store.__flexLastError;
  if (lastError && Date.now() - lastError.at < ERROR_BACKOFF_MS) {
    return hit ? { state: "ok", ...hit, stale: true } : { state: "error", message: lastError.message };
  }

  try {
    store.__flexInflight ??= fetchYearToDate(token, queryId).finally(() => {
      store.__flexInflight = undefined;
    });
    const ytd = await store.__flexInflight;
    store.__flexCache = { ytd, fetchedAt: new Date() };
    store.__flexLastError = undefined;
    return { state: "ok", ...store.__flexCache, stale: false };
  } catch (error) {
    const message = error instanceof FlexError ? error.message : "Unexpected error reading the Flex report.";
    console.warn(`Flex refresh failed: ${message}`);
    store.__flexLastError = { message, at: Date.now() };
    return hit ? { state: "ok", ...hit, stale: true } : { state: "error", message };
  }
}
