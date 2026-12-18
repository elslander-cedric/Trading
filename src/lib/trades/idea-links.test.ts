import { describe, expect, it } from "vitest";
import { ideaLinks, ideasOf } from "./idea-links";

const entry = (tradeIdeaId: string | null, permId: number | null, execIds: string[]) => ({
  tradeIdeaId,
  permId,
  events: [
    { time: "t", kind: "submitted", data: {} },
    ...execIds.map((execId) => ({ time: "t", kind: "execution", data: { execution: { execId } } })),
  ],
});

describe("ideasOf", () => {
  const links = ideaLinks([entry("idea-1", 111, ["e1.a.01.01"]), entry(null, 222, ["e2.a.01.01"]), entry("idea-2", 333, [])]);

  it("finds the idea by an Execution the journal saw", () => {
    expect(ideasOf({ execIds: ["e1.a.01.01", "e9.a.01.01"], orderIds: [] }, links)).toEqual(["idea-1"]);
  });

  it("falls back to the order's perm id (Flex's ibOrderID)", () => {
    expect(ideasOf({ execIds: ["e8.a.01.01"], orderIds: ["333"] }, links)).toEqual(["idea-2"]);
  });

  it("has none for orders not placed from an idea", () => {
    expect(ideasOf({ execIds: ["e2.a.01.01"], orderIds: ["222"] }, links)).toEqual([]);
  });

  it("lists an opening and a closing idea once each", () => {
    expect(ideasOf({ execIds: ["e1.a.01.01"], orderIds: ["111", "333"] }, links)).toEqual(["idea-1", "idea-2"]);
  });
});
