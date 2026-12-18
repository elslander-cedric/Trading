import "server-only";
import { BENCHMARKS } from "../benchmark/load";
import { gatewayGet } from "../ibkr/gateway";
import { snapshots } from "../ibkr/snapshot";
import type { RawSnapshot } from "../ibkr/types";
import { parseSnapshotNumber } from "../portfolio/model";
import { buildEvidence, chartSeries, scanMarketFor, type Mover, type Quote } from "./checklist";
import { toBars, type Bar, type RawHistoryBar } from "./indicators";
import type { EvidenceVersion, IdeaInstrument } from "./model";
import { gatherNewsEvidence } from "./news-gather";
import { runScan } from "./scanner";
import { scanRequest } from "./screener";

/** Gathers the Research Checklist's IBKR data and turns it into Evidence. */

const VIX_CONID = 13455763; // CBOE Volatility Index, verified 2026-11-29
const MOVERS = 5;
export const QUOTE_FIELDS = ["31", "83", "6509", "7686"];

export function toQuote(row: RawSnapshot | undefined): Quote | null {
  if (!row) return null;
  const change = parseSnapshotNumber(row["83"])?.value;
  const earnings = row["7686"];
  return {
    last: parseSnapshotNumber(row["31"])?.value ?? null,
    changePct: change === undefined ? null : change / 100,
    availability: typeof row["6509"] === "string" ? row["6509"] : null,
    nextEarnings: typeof earnings === "string" ? earnings : null,
  };
}

// Daily bars change once a day, so keep them for an hour per contract.
const BARS_TTL_MS = 60 * 60 * 1000;
const barCache = ((globalThis as { __ideaBars?: Map<number, { at: number; bars: Bar[] }> }).__ideaBars ??= new Map());
let historyQueue: Promise<unknown> = Promise.resolve();

/** About two years of daily bars, so the 200-day average is warmed up for the last year. One request at a time. */
export async function dailyBars(conid: number): Promise<Bar[]> {
  const hit = barCache.get(conid);
  if (hit && Date.now() - hit.at < BARS_TTL_MS) return hit.bars;
  const run = historyQueue.then(() => gatewayGet<{ data?: RawHistoryBar[] }>(`/iserver/marketdata/history?conid=${conid}&period=2y&bar=1d`));
  historyQueue = run.catch(() => undefined);
  const bars = toBars((await run).data);
  barCache.set(conid, { at: Date.now(), bars });
  return bars;
}

async function movers(instrument: IdeaInstrument): Promise<{ label: string; gainers: Mover[]; losers: Mover[] } | null> {
  const market = scanMarketFor(instrument.exchange);
  if (!market) return null;
  const gainers = (await runScan(scanRequest("TOP_PERC_GAIN", market))).slice(0, MOVERS);
  const losers = (await runScan(scanRequest("TOP_PERC_LOSE", market))).slice(0, MOVERS);
  const rows = await snapshots([...new Set([...gainers, ...losers])], ["55", "83"], ["83"]);
  const byConid = new Map(rows.map((r) => [Number(r.conid), r]));
  const toMover = (conid: number): Mover => {
    const row = byConid.get(conid);
    const change = parseSnapshotNumber(row?.["83"])?.value;
    return { symbol: typeof row?.["55"] === "string" ? row["55"] : String(conid), changePct: change === undefined ? null : change / 100 };
  };
  return { label: market.label, gainers: gainers.map(toMover), losers: losers.map(toMover) };
}

export type Checklist = { evidence: EvidenceVersion; chart: ReturnType<typeof chartSeries> };

export async function gatherChecklist(instrument: IdeaInstrument): Promise<Checklist> {
  // Several /iserver endpoints only work after the account list is loaded.
  await gatewayGet("/iserver/accounts");
  const conids = [instrument.conid, ...BENCHMARKS.map((b) => b.conid), VIX_CONID];
  const rows = await snapshots([...new Set(conids)], QUOTE_FIELDS);
  const byConid = new Map(rows.map((r) => [Number(r.conid), r]));

  const bars = await dailyBars(instrument.conid);
  const benchmarks = [];
  for (const b of BENCHMARKS) benchmarks.push({ name: b.name, quote: toQuote(byConid.get(b.conid)), bars: await dailyBars(b.conid) });

  let mv = null;
  try {
    mv = await movers(instrument);
  } catch (error) {
    // Movers are context, not essential: leave them out rather than fail the checklist.
    console.warn("Scanner failed:", error instanceof Error ? error.message : error);
  }

  const evidence = buildEvidence({
    instrument,
    now: new Date(),
    quote: toQuote(byConid.get(instrument.conid)),
    bars,
    benchmarks,
    vix: toQuote(byConid.get(VIX_CONID)),
    movers: mv,
  });
  // News and Analyst Views come from IB Gateway through the backend (ADR 0005).
  evidence.items.push(...(await gatherNewsEvidence(instrument.conid)));
  return { evidence, chart: chartSeries(bars) };
}
