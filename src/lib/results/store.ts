import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { dataDir } from "../ideas/store";
import type { EnteredFields, ResultsDate } from "./results";

/** Results Dates the user entered: one JSON file per contract id in the data folder (ADR 0003). */

const SCHEMA_VERSION = 1;

type Stored = EnteredFields & { schemaVersion: number; conid: number; enteredAt: string };

function fileOf(root: string, conid: number): string {
  // Ids come back from the browser, so never let one name a path outside the folder.
  if (!Number.isSafeInteger(conid) || conid <= 0) throw new Error("Not a valid Instrument.");
  return path.join(root, "results-dates", `${conid}.json`);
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
  const file = fileOf(root, conid);
  await mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
  const stored: Stored = { schemaVersion: SCHEMA_VERSION, conid, ...fields, enteredAt: now.toISOString() };
  await writeFile(temp, JSON.stringify(stored, null, 2) + "\n");
  await rename(temp, file);
}

/** Removes the user's own date, at their request. */
export async function removeEnteredDate(conid: number, root = dataDir()): Promise<void> {
  await rm(fileOf(root, conid), { force: true });
}
