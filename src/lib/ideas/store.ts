import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { IDEA_SCHEMA_VERSION, type TradeIdea } from "./model";

/**
 * Trade Ideas on disk: one JSON file per idea in the data folder outside the repo (ADR 0003).
 * Writes go to a temporary file first and are then renamed, so a record is never half-written.
 */

export function dataDir(): string {
  return process.env.TRADING_DATA_DIR ?? path.join(os.homedir(), "Library", "Application Support", "Trading App");
}

const ideasDir = (root: string) => path.join(root, "trade-ideas");
const ID_PATTERN = /^[A-Za-z0-9-]{1,64}$/;

function fileOf(root: string, id: string): string {
  // Ids come back from the browser, so never let one name a path outside the folder.
  if (!ID_PATTERN.test(id)) throw new Error(`Not a Trade Idea id: ${JSON.stringify(id)}`);
  return path.join(ideasDir(root), `${id}.json`);
}

function parse(text: string, file: string): TradeIdea {
  const idea = JSON.parse(text) as TradeIdea;
  if (idea.schemaVersion !== IDEA_SCHEMA_VERSION) {
    throw new Error(`${file} has schema version ${idea.schemaVersion}; this app reads version ${IDEA_SCHEMA_VERSION}.`);
  }
  return idea;
}

/** All Trade Ideas, most recently changed first. */
export async function listIdeas(root = dataDir()): Promise<TradeIdea[]> {
  let names: string[];
  try {
    names = await readdir(ideasDir(root));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  const ideas = await Promise.all(
    names
      .filter((n) => n.endsWith(".json"))
      .map(async (n) => {
        const file = path.join(ideasDir(root), n);
        return parse(await readFile(file, "utf8"), file);
      }),
  );
  return ideas.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function getIdea(id: string, root = dataDir()): Promise<TradeIdea | null> {
  const file = fileOf(root, id);
  try {
    return parse(await readFile(file, "utf8"), file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function saveIdea(idea: TradeIdea, root = dataDir()): Promise<void> {
  const file = fileOf(root, idea.id);
  await mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temp, JSON.stringify(idea, null, 2) + "\n");
  await rename(temp, file);
}
