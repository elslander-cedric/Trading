import "server-only";
import { contractDetails } from "../backend/client";
import type { EvidenceItem, IdeaInstrument } from "./model";
import { REGISTER_DAYS, afmFor, afmName, parseAfm, parseStori, registerEvidence, registersFor, type AfmRow, type Announcement, type RegisterId, type RegisterResult } from "./registers";

/** Fetches official company announcements (ADR 0004). Never throws: a failure becomes an Evidence item. */

const STORI_URL = "https://webapi.fsma.be/api/v1/en/stori/result";
const AFM_URL = "https://www.afm.nl/export.aspx?type=fb94a1d1-ee14-4103-b6ca-02ad6ec9d8b6&format=xml";
const STORI_TTL_MS = 60 * 60 * 1000;
const AFM_TTL_MS = 6 * 60 * 60 * 1000;

const store = globalThis as {
  __storiCache?: Map<string, { at: number; announcements: Announcement[] }>;
  __afmCache?: { at: number; rows: Promise<AfmRow[]> };
};

async function stori(isin: string, now: Date): Promise<Announcement[]> {
  const cache = (store.__storiCache ??= new Map());
  const hit = cache.get(isin);
  if (hit && Date.now() - hit.at < STORI_TTL_MS) return hit.announcements;
  const publicationStart = new Date(now.getTime() - REGISTER_DAYS * 86_400_000).toISOString().slice(0, 10);
  const response = await fetch(STORI_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ isinCode: isin, publicationStart, pageSize: 100 }),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const announcements = parseStori(await response.json());
  cache.set(isin, { at: Date.now(), announcements });
  return announcements;
}

/** The recent rows for all companies. The export is the whole register (11 MB), newest first, so reading stops once it is past the window. */
async function fetchAfm(now: Date): Promise<AfmRow[]> {
  const response = await fetch(AFM_URL, { cache: "no-store", signal: AbortSignal.timeout(20_000) });
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
  const oldest = new Date(now.getTime() - REGISTER_DAYS * 86_400_000).toISOString();
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  const rows: AfmRow[] = [];
  let rest = "";
  for (;;) {
    const { done, value } = await reader.read();
    rest += value ?? "";
    // Parse up to the last row that has arrived whole, and keep the remainder for the next chunk.
    const end = done ? rest.length : rest.lastIndexOf("<vermelding><titel>");
    if (end > 0) {
      rows.push(...parseAfm(rest.slice(0, end)));
      rest = rest.slice(end);
    }
    if (done) break;
    if (rows.length > 0 && rows[rows.length - 1].time < oldest) {
      await reader.cancel();
      break;
    }
  }
  if (rows.length === 0) throw new Error("no rows");
  return rows;
}

function afmRows(now: Date): Promise<AfmRow[]> {
  if (store.__afmCache && Date.now() - store.__afmCache.at < AFM_TTL_MS) return store.__afmCache.rows;
  const entry = { at: Date.now(), rows: fetchAfm(now) };
  store.__afmCache = entry;
  entry.rows.catch(() => {
    if (store.__afmCache === entry) store.__afmCache = undefined; // try again next time
  });
  return entry.rows;
}

async function ask(register: RegisterId, instrument: IdeaInstrument, now: Date): Promise<RegisterResult> {
  if (register === "afm") {
    const name = afmName(instrument);
    try {
      return { register, lookedFor: name, outcome: { state: "ok", announcements: afmFor(await afmRows(now), name) } };
    } catch {
      return { register, lookedFor: name, outcome: { state: "error", message: "the AFM register could not be read" } };
    }
  }
  let isin: string | null;
  try {
    isin = (await contractDetails([instrument.conid]))[0]?.isin ?? null;
  } catch {
    return { register, lookedFor: instrument.name, outcome: { state: "error", message: "the ISIN could not be read from IB Gateway" } };
  }
  if (!isin) return { register, lookedFor: instrument.name, outcome: { state: "error", message: "IBKR gave no ISIN to search with" } };
  try {
    return { register, lookedFor: isin, outcome: { state: "ok", announcements: await stori(isin, now) } };
  } catch {
    return { register, lookedFor: isin, outcome: { state: "error", message: "the STORI register could not be read" } };
  }
}

export async function gatherRegisterEvidence(instrument: IdeaInstrument, now = new Date()): Promise<EvidenceItem[]> {
  return registerEvidence(await Promise.all(registersFor(instrument).map((r) => ask(r, instrument, now))), now);
}
