import "server-only";
import { BackendDownError, newsHeadlines, newsProviders, type NewsProvider } from "../backend/client";
import type { EvidenceItem } from "./model";
import { NEWS_CHECKS, NEWS_REQUEST_MAX, newsEvidence, splitProviders, usNewsListing, type NewsCheckResult } from "./news";

/**
 * Gathers the News and Analyst Views steps through the Java backend (ADR 0005). Never
 * throws: when the backend or IB Gateway is down, the steps say so and the rest of the
 * checklist is still gathered.
 */

// The account's providers change rarely, so ask once an hour.
const PROVIDERS_TTL_MS = 60 * 60 * 1000;
const cache = ((globalThis as { __newsProviders?: { at: number; providers: NewsProvider[] } }).__newsProviders ??= { at: 0, providers: [] });

async function accountProviders(): Promise<NewsProvider[]> {
  if (cache.at > 0 && Date.now() - cache.at < PROVIDERS_TTL_MS) return cache.providers;
  const providers = await newsProviders();
  Object.assign(cache, { at: Date.now(), providers });
  return providers;
}

export async function gatherNewsEvidence(conid: number, now = new Date()): Promise<EvidenceItem[]> {
  const listing = usNewsListing(conid);
  let providers: NewsProvider[];
  try {
    providers = await accountProviders();
  } catch (error) {
    const outcome: NewsCheckResult = { state: "error", message: messageOf(error) };
    return newsEvidence({ now, providers: [], results: NEWS_CHECKS.map((check) => ({ check, outcome })) });
  }

  const results = [];
  for (const check of NEWS_CHECKS) {
    const { requested, missing } = splitProviders(check, providers);
    let outcome: NewsCheckResult;
    try {
      const result = requested.length ? await newsHeadlines(listing?.conid ?? conid, requested, check.days, NEWS_REQUEST_MAX) : null;
      outcome = { state: "ok", missing, result };
    } catch (error) {
      outcome = { state: "error", message: messageOf(error) };
    }
    results.push({ check, outcome });
  }
  return newsEvidence({ now, providers, results, listing });
}

function messageOf(error: unknown): string {
  if (error instanceof BackendDownError) return "the backend is not running";
  return error instanceof Error ? error.message : String(error);
}
