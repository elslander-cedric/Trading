import "server-only";
import { BENCHMARKS } from "../benchmark/load";
import { dailyBarsFor, marketSnapshots } from "../backend/client";
import { buildEvidence, chartSeries, scanMarketFor, toQuote, type Mover, type Quote } from "./checklist";
import { gatherFinnhubEvidence } from "./finnhub-gather";
import { toBars, type Bar } from "./indicators";
import type { EvidenceVersion, IdeaInstrument } from "./model";
import { gatherNewsEvidence } from "./news-gather";
import { gatherRegisterEvidence } from "./registers-gather";
import { resultsFor } from "../results/gather";
import { runScan } from "./scanner";
import { scanConids, scanRequest } from "./screener";

/** Gathers the Research Checklist's data, from IBKR through the backend, Results Dates from the user or Finnhub, and news from Finnhub and the official registers, and turns it into Evidence. */

const VIX_CONID = 13455763; // CBOE Volatility Index, verified 2026-11-29
const MOVERS = 5;

/** Quotes by conid, one backend request for all of them. */
export async function quotes(conids: number[]): Promise<Map<number, Quote | null>> {
  if (conids.length === 0) return new Map();
  const rows = await marketSnapshots([...new Set(conids)]);
  return new Map(rows.map((r) => [r.conId, toQuote(r)]));
}

// Daily bars change once a day, so keep them for an hour per contract. The backend paces the requests.
const BARS_TTL_MS = 60 * 60 * 1000;
const barCache = ((globalThis as { __ideaBars?: Map<number, { at: number; bars: Bar[] }> }).__ideaBars ??= new Map());

/** About two years of daily bars, so the 200-day average is warmed up for the last year. */
export async function dailyBars(conid: number): Promise<Bar[]> {
  const hit = barCache.get(conid);
  if (hit && Date.now() - hit.at < BARS_TTL_MS) return hit.bars;
  const bars = toBars(await dailyBarsFor(conid));
  barCache.set(conid, { at: Date.now(), bars });
  return bars;
}

async function movers(instrument: IdeaInstrument): Promise<{ label: string; gainers: Mover[]; losers: Mover[] } | null> {
  const market = scanMarketFor(instrument.exchange);
  if (!market) return null;
  const [gainScan, loseScan] = [await runScan(scanRequest("TOP_PERC_GAIN", market)), await runScan(scanRequest("TOP_PERC_LOSE", market))];
  const gainers = scanConids(gainScan).slice(0, MOVERS);
  const losers = scanConids(loseScan).slice(0, MOVERS);
  const symbols = new Map([...gainScan.rows, ...loseScan.rows].map((r) => [r.conId, r.symbol]));
  const byConid = await quotes([...gainers, ...losers]);
  const toMover = (conid: number): Mover => ({ symbol: symbols.get(conid) ?? String(conid), changePct: byConid.get(conid)?.changePct ?? null });
  return { label: market.label, gainers: gainers.map(toMover), losers: losers.map(toMover) };
}

export type Checklist = { evidence: EvidenceVersion; chart: ReturnType<typeof chartSeries> };

export async function gatherChecklist(instrument: IdeaInstrument): Promise<Checklist> {
  const byConid = await quotes([instrument.conid, ...BENCHMARKS.map((b) => b.conid), VIX_CONID]);

  const [bars, ...benchmarkBars] = await Promise.all([dailyBars(instrument.conid), ...BENCHMARKS.map((b) => dailyBars(b.conid))]);
  const benchmarks = BENCHMARKS.map((b, i) => ({ name: b.name, quote: byConid.get(b.conid) ?? null, bars: benchmarkBars[i] }));

  let mv = null;
  try {
    mv = await movers(instrument);
  } catch (error) {
    // Movers are context, not essential: leave them out rather than fail the checklist.
    console.warn("Scanner failed:", error instanceof Error ? error.message : error);
  }

  const now = new Date();
  const evidence = buildEvidence({
    instrument,
    now,
    results: await resultsFor(instrument, now),
    quote: byConid.get(instrument.conid) ?? null,
    bars,
    benchmarks,
    vix: byConid.get(VIX_CONID) ?? null,
    movers: mv,
  });
  // News and Analyst Views come from IB Gateway through the backend (ADR 0005).
  // The Belgian and Dutch registers add company announcements, Finnhub company and market headlines (ADR 0004).
  const news = await Promise.all([gatherNewsEvidence(instrument.conid), gatherRegisterEvidence(instrument), gatherFinnhubEvidence(instrument)]);
  evidence.items.push(...news.flat());
  return { evidence, chart: chartSeries(bars) };
}
