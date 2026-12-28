import type { EvidenceItem, IdeaInstrument } from "./model";

/**
 * Official company announcements for the News step (ADR 0004), as pure functions: the
 * Belgian FSMA's STORI register, by ISIN, and the Dutch AFM's register of inside
 * information, by company name. Title, time and link only.
 */

export type Announcement = { time: string; title: string; url: string | null };

export type RegisterId = "stori" | "afm";

/** What asking one register produced. `lookedFor` is the ISIN or company name used. */
export type RegisterResult = { register: RegisterId; lookedFor: string; outcome: { state: "ok"; announcements: Announcement[] } | { state: "error"; message: string } };

export const REGISTER_DAYS = 90;
export const REGISTER_SHOWN_MAX = 8;

const NAMES: Record<RegisterId, string> = { stori: "FSMA STORI (Belgium)", afm: "AFM register (Netherlands)" };

/** The registers that can cover an Instrument: Stocks listed in Brussels or Amsterdam. ETFs are in neither. */
export function registersFor(instrument: Pick<IdeaInstrument, "exchange" | "type">): RegisterId[] {
  if (instrument.type !== "Stock") return [];
  if (instrument.exchange === "ENEXT.BE") return ["stori"];
  if (instrument.exchange === "AEB") return ["afm"];
  return [];
}

/** A wall-clock time in Brussels or Amsterdam (the same zone) as ISO in UTC. */
export function localToIso(year: number, month: number, day: number, hour: number, minute: number, second = 0): string {
  const wall = Date.UTC(year, month - 1, day, hour, minute, second);
  const offsetAt = (t: number) => {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Brussels", hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" }).formatToParts(t);
    const n = (type: string) => Number(parts.find((p) => p.type === type)?.value);
    return Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second")) - t;
  };
  return new Date(wall - offsetAt(wall - offsetAt(wall))).toISOString();
}

// --- FSMA STORI ---

const STORI_DOWNLOAD = "https://webapi.fsma.be/api/v1/en/stori/download?fileDataId=";
const LANGUAGES = ["en", "nl", "fr"];

type StoriDocument = { fileDataId?: unknown; language?: unknown; title?: unknown };

/** Reads a STORI answer, newest first. The API is undocumented, so anything unexpected is an error or a skipped row. */
export function parseStori(json: unknown): Announcement[] {
  const rows = (json as { storiResultItems?: unknown } | null)?.storiResultItems;
  if (!Array.isArray(rows)) throw new Error("STORI sent an answer the app can't read.");
  const out: Announcement[] = [];
  for (const row of rows as Record<string, unknown>[]) {
    const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)/.exec(String(row?.datePublication ?? ""));
    if (!m) continue;
    const documents = (Array.isArray(row.mainDocuments) ? row.mainDocuments : []) as StoriDocument[];
    const document = LANGUAGES.map((l) => documents.find((d) => d.language === l)).find(Boolean) ?? documents[0];
    const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
    // Titles are often file names, so the kind of filing goes first.
    const title = [text(row.reportingTopicName), (text(row.documentTitle) || text(document?.title)).replace(/\.(pdf|docx?|html?|xhtml|zip)$/i, "")].filter(Boolean).join(": ");
    if (!title) continue;
    const id = text(document?.fileDataId);
    const [, y, mo, d, h, mi, s] = m.map(Number);
    out.push({ time: localToIso(y, mo, d, h, mi, s), title, url: /^[0-9a-f-]{36}$/i.test(id) ? STORI_DOWNLOAD + id : null });
  }
  return out.sort((a, b) => b.time.localeCompare(a.time));
}

// --- AFM ---

const AFM_DETAILS = "https://www.afm.nl/en/sector/registers/meldingenregisters/openbaarmaking-voorwetenschap/details?id=";

export type AfmRow = Announcement & { company: string };

const AFM_ROW = /<vermelding><titel>([^<]*)<\/titel>[\s\S]*?<registerdate>([^<]*)<\/registerdate><formid>([^<]*)<\/formid>[\s\S]*?<statutairenaam>([^<]*)<\/statutairenaam>/g;

/** Reads the complete rows in the AFM's XML export, or in the first part of it: the export is newest first. */
export function parseAfm(xml: string): AfmRow[] {
  const out: AfmRow[] = [];
  for (const [, title, date, id, company] of xml.matchAll(AFM_ROW)) {
    const m = /^(\d+)\/(\d+)\/(\d{4}) (\d+):(\d\d):(\d\d) (AM|PM)$/.exec(date.trim());
    if (!m || !title.trim()) continue;
    const [month, day, year, hour, minute, second] = m.slice(1, 7).map(Number);
    out.push({
      time: localToIso(year, month, day, (hour % 12) + (m[7] === "PM" ? 12 : 0), minute, second),
      title: decode(title),
      company: decode(company),
      url: /^[\w-]+$/.test(id) ? AFM_DETAILS + id : null,
    });
  }
  return out;
}

const decode = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&").trim();

/** Names IBKR cuts short, by conid. Others match on the name itself. */
const AFM_NAMES: Record<number, string> = {
  240486295: "Koninklijke Ahold Delhaize N.V.",
};

export const afmName = (instrument: Pick<IdeaInstrument, "conid" | "name">): string => AFM_NAMES[instrument.conid] ?? instrument.name;

/** A company name without case, accents, punctuation and legal form, so "ASML HOLDING NV" equals "ASML Holding N.V.". */
export function companyKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f.']/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim()
    .replace(/ (NV|BV|PLC|SA|SE|LTD|AG)$/, "");
}

/** One company's rows. The whole name must match: "Heineken" is not "Heineken Holding". */
export function afmFor(rows: AfmRow[], name: string): Announcement[] {
  const key = companyKey(name);
  return rows.filter((r) => companyKey(r.company) === key).map(({ time, title, url }) => ({ time, title, url }));
}

// --- Evidence ---

/** Buyback programmes file a notice every week or day, which would push out everything else. */
const BUYBACK = /buy[\s-]?backs?|own shares/i;

export function registerEvidence(results: RegisterResult[], now: Date, timeZone?: string): EvidenceItem[] {
  const items: EvidenceItem[] = [];
  for (const { register, lookedFor, outcome } of results) {
    const label = `Company announcements, last ${REGISTER_DAYS} days`;
    const source = `${NAMES[register]}, company announcement`;
    const single = (value: string, itemLabel = label) => items.push({ step: "news", label: itemLabel, value, source, asOf: now.toISOString() });
    if (outcome.state === "error") {
      single(`Not available: ${outcome.message}`);
      continue;
    }
    const all = outcome.announcements.filter((a) => Date.parse(a.time) >= now.getTime() - REGISTER_DAYS * 86_400_000);
    const newestBuyback = all.find((a) => BUYBACK.test(a.title));
    const recent = all.filter((a) => a === newestBuyback || !BUYBACK.test(a.title));
    // Names the search, because an AFM name that doesn't match looks the same as a quiet company.
    if (recent.length === 0) single(`None found for ${lookedFor}`);
    for (const a of recent.slice(0, REGISTER_SHOWN_MAX)) {
      const when = new Date(a.time).toLocaleString("nl-BE", { timeZone, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
      items.push({ step: "news", label: when, value: a.title, source, asOf: a.time, ...(a.url ? { url: a.url } : {}) });
    }
    if (recent.length > REGISTER_SHOWN_MAX) single(`${recent.length - REGISTER_SHOWN_MAX} more not shown`, `More, ${label.toLowerCase()}`);
    if (all.length > recent.length) single(`${all.length - recent.length} older not shown`, `Share buyback notices, last ${REGISTER_DAYS} days`);
  }
  return items;
}
