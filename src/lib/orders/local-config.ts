import { readFile } from "node:fs/promises";
import path from "node:path";
import { dataDir } from "../ideas/store";

/**
 * The order ticket's own settings, from `orders.properties` in the data folder: the same
 * file as the Order Value Limit (ADR 0007), so every order setting is in one place, outside
 * the repo and the interface. The backend ignores keys it doesn't know.
 *
 * <pre>
 * # Flag a Trade Idea's order when the live price is this many percent from its entry.
 * ideaEntryDriftPercent=2
 * </pre>
 */

export const DEFAULT_ENTRY_DRIFT_PERCENT = 2;

export type TicketSettings = { ideaEntryDriftPercent: number };

/** Reads the settings from the text of a .properties file. Anything missing or unreadable takes its default. */
export function parseTicketSettings(text: string): TicketSettings {
  let drift = DEFAULT_ENTRY_DRIFT_PERCENT;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#") || line.startsWith("!")) continue;
    const m = /^ideaEntryDriftPercent\s*[=:]\s*(.*)$/.exec(line);
    if (!m) continue;
    const n = Number(m[1].trim());
    if (m[1].trim() !== "" && Number.isFinite(n) && n >= 0 && n <= 100) drift = n;
  }
  return { ideaEntryDriftPercent: drift };
}

/** The settings from the data folder; the defaults when the file is missing. */
export async function loadTicketSettings(root = dataDir()): Promise<TicketSettings> {
  try {
    return parseTicketSettings(await readFile(path.join(root, "orders.properties"), "utf8"));
  } catch {
    return parseTicketSettings("");
  }
}
