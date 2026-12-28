import "server-only";

/** One request to Finnhub's free API (ADR 0004). Never throws: a failure becomes a message to show. */

const BASE = "https://finnhub.io/api/v1";

export type FinnhubAnswer<T> = { state: "ok"; value: T } | { state: "error"; message: string; /** The request limit, so asking again in a minute can work. */ limited?: true } | { state: "noKey" };

/** `parse` may throw on an answer it can't read. */
export async function finnhubRequest<T>(path: string, params: Record<string, string>, parse: (json: unknown) => T, timeoutMs = 10_000): Promise<FinnhubAnswer<T>> {
  const key = process.env.FINNHUB_API_KEY?.trim();
  if (!key) return { state: "noKey" };
  try {
    // The key goes in a header, so it can't end up in a logged URL.
    const response = await fetch(`${BASE}/${path}?${new URLSearchParams(params)}`, {
      headers: { "X-Finnhub-Token": key },
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status === 401) return { state: "error", message: "Finnhub refused the API key" };
    if (response.status === 403) return { state: "error", message: "Finnhub's free plan doesn't cover this" };
    if (response.status === 429) return { state: "error", message: "Finnhub's request limit is reached, try again in a minute", limited: true };
    if (!response.ok) return { state: "error", message: `Finnhub returned HTTP ${response.status}` };
    return { state: "ok", value: parse(await response.json()) };
  } catch {
    return { state: "error", message: "Finnhub could not be reached or sent an unreadable answer" };
  }
}
