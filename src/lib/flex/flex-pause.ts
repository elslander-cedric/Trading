import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { cacheDir } from "../cache-dir";

/**
 * Remembers on disk that IBKR refused the Flex token or query, so neither a restart nor an open
 * page keeps asking: repeated failures lock the token (error 1025), and IBKR doesn't say for how long.
 */

/** Codes that asking again can't solve: 1010 to 1016 are the token, query or account, 1025 is the lock itself. */
const REFUSED = new Set([1010, 1011, 1012, 1013, 1014, 1015, 1016, 1025]);
const PAUSE_MS = 6 * 60 * 60 * 1000;

type Credentials = { token: string; queryId: string };
type Pause = { credentials: string; code: number; message: string; retryAt: string };

const file = () => path.join(cacheDir(), "flex-pause.json");
/** Tells whether the token or query id changed since, without storing them. */
const fingerprint = (c: Credentials) => createHash("sha256").update(`${c.token}|${c.queryId}`).digest("hex").slice(0, 16);
// Also kept in memory, for a disk that can't be written.
const store = globalThis as { __flexPause?: Pause };

export const isRefusal = (code: number | undefined): code is number => code !== undefined && REFUSED.has(code);

/** The refusal still in force for these credentials, or null. A changed token or query id is tried at once. */
export async function activePause(credentials: Credentials, now = new Date()): Promise<{ code: number; message: string } | null> {
  let pause = store.__flexPause;
  if (!pause) {
    try {
      pause = JSON.parse(await readFile(file(), "utf8")) as Pause;
    } catch {
      return null;
    }
  }
  if (pause.credentials !== fingerprint(credentials) || !(now.getTime() < Date.parse(pause.retryAt))) return null;
  const when = new Date(pause.retryAt).toLocaleString("nl-BE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  return {
    code: pause.code,
    message: `${pause.message} The app waits until ${when} before asking again. Check the token and query id (docs/flex-setup.md); after a change in .env.local, restart and it is tried at once.`,
  };
}

export async function startPause(credentials: Credentials, code: number, message: string, now = new Date()): Promise<void> {
  const pause: Pause = { credentials: fingerprint(credentials), code, message, retryAt: new Date(now.getTime() + PAUSE_MS).toISOString() };
  store.__flexPause = pause;
  try {
    await mkdir(cacheDir(), { recursive: true });
    const temp = `${file()}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(temp, JSON.stringify(pause, null, 2) + "\n");
    await rename(temp, file());
  } catch (error) {
    console.warn("The Flex pause can't be saved:", error instanceof Error ? error.message : error);
  }
}
