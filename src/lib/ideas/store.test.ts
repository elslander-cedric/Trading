import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newIdea, type IdeaDraft } from "./model";
import { getIdea, listIdeas, saveIdea } from "./store";

const draft: IdeaDraft = {
  instrument: { conid: 1, symbol: "AAPL", name: "APPLE INC", exchange: "NASDAQ", currency: "USD", type: "Stock" },
  side: "buy",
  reason: "Test",
  entryLimit: 200,
  quantity: 1,
  stopLevel: 190,
  targetLevel: null,
  actBy: null,
};

let root: string;
beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "ideas-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("idea store", () => {
  it("lists nothing before the first idea is saved", async () => {
    expect(await listIdeas(root)).toEqual([]);
  });

  it("saves, reads back and lists ideas, most recently changed first, leaving no temporary files", async () => {
    const a = newIdea(draft, "a", new Date("2026-11-01T00:00:00Z"));
    const b = newIdea(draft, "b", new Date("2026-11-02T00:00:00Z"));
    await saveIdea(a, root);
    await saveIdea(b, root);
    expect(await getIdea("a", root)).toEqual(a);
    expect((await listIdeas(root)).map((i) => i.id)).toEqual(["b", "a"]);
    expect(await readdir(path.join(root, "trade-ideas"))).toEqual(["a.json", "b.json"]);
  });

  it("returns null for an unknown id and refuses ids that could name another path", async () => {
    expect(await getIdea("missing", root)).toBeNull();
    await expect(getIdea("../secrets", root)).rejects.toThrow(/Not a Trade Idea id/);
  });
});
