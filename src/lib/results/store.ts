import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { IdeaInstrument } from "../ideas/model";
import { dataDir } from "../ideas/store";
import type { EnteredFields, ResultsDate } from "./results";

/** Results Dates the user entered, and the Stocks they follow: one JSON file per contract id in the data folder (ADR 0003). */

const SCHEMA_VERSION = 1;

type Stored = EnteredFields & { schemaVersion: number; conid: number; enteredAt: string };

function fileOf(root: string, conid: number, folder = "results-dates"): string {
  // Ids come back from the browser, so never let one name a path outside the folder.
  if (!Number.isSafeInteger(conid) || conid <= 0) throw new Error("Not a valid Instrument.");
  return path.join(root, folder, `${conid}.json`);
}

export async function enteredDate(conid: number, root = dataDir()): Promise<ResultsDate | null> {
  const file = fileOf(root, conid);
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  const s = JSON.parse(text) as Stored;
  if (s.schemaVersion !== SCHEMA_VERSION) throw new Error(`${file} has schema version ${s.schemaVersion}; this app reads version ${SCHEMA_VERSION}.`);
  return { date: s.date, session: s.session, period: null, status: "entered", source: "Entered by you", checkedAt: s.enteredAt, url: s.url };
}

export async function saveEnteredDate(conid: number, fields: EnteredFields, now: Date, root = dataDir()): Promise<void> {
  const stored: Stored = { schemaVersion: SCHEMA_VERSION, conid, ...fields, enteredAt: now.toISOString() };
  await writeRecord(fileOf(root, conid), stored);
}

async function writeRecord(file: string, record: object): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temp, JSON.stringify(record, null, 2) + "\n");
  await rename(temp, file);
}

/** Removes the user's own date, at their request. */
export async function removeEnteredDate(conid: number, root = dataDir()): Promise<void> {
  await rm(fileOf(root, conid), { force: true });
}

// --- Followed Stocks ---

const FOLLOWED = "followed-stocks";

type StoredFollow = { schemaVersion: number; instrument: IdeaInstrument; followedAt: string };

export async function listFollowed(root = dataDir()): Promise<IdeaInstrument[]> {
  let names: string[];
  try {
    names = await readdir(path.join(root, FOLLOWED));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  return Promise.all(
    names
      .filter((n) => n.endsWith(".json"))
      .map(async (n) => {
        const file = path.join(root, FOLLOWED, n);
        const s = JSON.parse(await readFile(file, "utf8")) as StoredFollow;
        if (s.schemaVersion !== SCHEMA_VERSION) throw new Error(`${file} has schema version ${s.schemaVersion}; this app reads version ${SCHEMA_VERSION}.`);
        return s.instrument;
      }),
  );
}

export async function follow(instrument: IdeaInstrument, now: Date, root = dataDir()): Promise<void> {
  const stored: StoredFollow = { schemaVersion: SCHEMA_VERSION, instrument, followedAt: now.toISOString() };
  await writeRecord(fileOf(root, instrument.conid, FOLLOWED), stored);
}

/** Stops following, at the user's request. A date they entered is kept. */
export async function unfollow(conid: number, root = dataDir()): Promise<void> {
  await rm(fileOf(root, conid, FOLLOWED), { force: true });
}
