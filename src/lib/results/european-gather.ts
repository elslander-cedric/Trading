import "server-only";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { DAILY_LIMIT, dueSymbols, emptyLookups, europeanOutcome, europeanSymbol, parseAnswer, PROVIDER, usedOn, withAnswer, type Listing, type Lookups } from "./european";
import type { ProviderOutcome } from "./results";

/**
 * Looks up European Results Dates with Global Earnings API's free plan: 10 tickers a day, each
 * about once a week. The answers are kept on disk, or every restart would use up the day's limit.
 * They are the provider's data: delete the file when the account ends.
 */

const URL_BASE = "https://api.globalearningsapi.com/v1/earnings";
const RETRY_MS = 5 * 60 * 1000;

const cacheFile = () => path.join(process.env.TRADING_CACHE_DIR ?? path.join(process.cwd(), ".cache"), "global-earnings.json");
const apiKey = () => process.env.GLOBAL_EARNINGS_API_KEY?.trim();

type State = { queue: Promise<unknown>; failure: { until: number; message: string } | null; /** The same as the file, so an unwritable disk can't spend the limit again and again. */ lookups: Lookups | null };
const state = ((globalThis as { __globalEarnings?: State }).__globalEarnings ??= { queue: Promise.resolve(), failure: null, lookups: null });

async function read(): Promise<Lookups> {
  if (state.lookups) return state.lookups;
  try {
    const stored = JSON.parse(await readFile(cacheFile(), "utf8")) as Lookups;
    if (stored.schemaVersion === 1) return stored;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.warn("The European results cache can't be read, starting a new one.");
  }
  return emptyLookups();
}

async function write(lookups: Lookups): Promise<void> {
  const file = cacheFile();
  await mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temp, JSON.stringify(lookups, null, 2) + "\n");
  await rename(temp, file);
}

async function refresh(symbols: string[], key: string, now: Date): Promise<Lookups> {
  const lookups = await read();
  const today = now.toISOString().slice(0, 10);
  const asked = dueSymbols(lookups, symbols, today);
  if (asked.length === 0 || (state.failure && now.getTime() < state.failure.until)) return lookups;

  const fail = (message: string) => {
    state.failure = { until: now.getTime() + RETRY_MS, message };
    return lookups;
  };
  let updated: Lookups;
  try {
    const query = new URLSearchParams({ status: "upcoming", latest: "true", symbols: asked.join(",") });
    // The key goes in a header, so it can't end up in a logged URL.
    const response = await fetch(`${URL_BASE}?${query}`, { headers: { "X-API-KEY": key }, cache: "no-store", signal: AbortSignal.timeout(10_000) });
    if (response.ok) updated = withAnswer(lookups, asked, parseAnswer(await response.json()), now);
    else {
      const code = ((await response.json().catch(() => null)) as { error?: { code?: string } } | null)?.error?.code;
      if (response.status === 404 && code === "symbol_not_found") {
        updated = withAnswer(lookups, asked, { found: new Map(), notFound: asked, used: usedOn(lookups, today) }, now); // costs nothing
      } else if (response.status === 429 && code === "daily_limit_exceeded") {
        updated = { ...lookups, usage: { day: today, used: DAILY_LIMIT } }; // used elsewhere with the same account
      } else if (response.status === 401) return fail(`${PROVIDER} refused the API key`);
      else return fail(`${PROVIDER} returned HTTP ${response.status}`);
    }
  } catch {
    return fail(`${PROVIDER} could not be reached or sent an unreadable answer`);
  }
  state.failure = null;
  state.lookups = updated;
  try {
    await write(updated);
  } catch (error) {
    console.warn("The European results cache can't be written:", error instanceof Error ? error.message : error);
  }
  return updated;
}

/** Refreshes what is due, one request at a time so two pages can't both spend the day's limit. */
function lookUp(symbols: string[], now: Date): Promise<Lookups> {
  const key = apiKey();
  const run = state.queue.then(() => (key ? refresh(symbols, key, now) : read()));
  state.queue = run.catch(() => undefined);
  return run;
}

/** Looks a whole list up in one request. Call it before asking for each listing's date. */
export async function prepareEuropean(listings: Listing[], now: Date): Promise<void> {
  const symbols = listings.flatMap((l) => europeanSymbol(l) ?? []);
  if (symbols.length > 0 && apiKey()) await lookUp(symbols, now);
}

/** One listing's next date, or null when its exchange isn't one the app asks this provider about. */
export async function europeanResults(listing: Listing, now: Date): Promise<ProviderOutcome | null> {
  const symbol = europeanSymbol(listing);
  if (!symbol) return null;
  if (!apiKey()) return { state: "none", reason: `${PROVIDER} is not set up (docs/global-earnings-setup.md)` };
  const lookups = await lookUp([symbol], now);
  const lookup = lookups.symbols[symbol];
  if (lookup) return europeanOutcome(listing, symbol, lookup, now.toISOString().slice(0, 10));
  if (state.failure && now.getTime() < state.failure.until) return { state: "error", message: state.failure.message };
  return { state: "none", reason: `Today's ${DAILY_LIMIT} free lookups at ${PROVIDER} are used up; it will be looked up on a later day` };
}
