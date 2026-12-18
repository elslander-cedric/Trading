import { describe, expect, it } from "vitest";
import { parseTicketSettings } from "./local-config";

describe("parseTicketSettings", () => {
  it("reads the Trade Idea drift threshold next to the order guards' settings", () => {
    expect(parseTicketSettings("orderValueLimit=5000\nideaEntryDriftPercent = 3.5\n")).toEqual({ ideaEntryDriftPercent: 3.5 });
  });

  it("defaults to 2% when missing, commented out or unreadable", () => {
    expect(parseTicketSettings("")).toEqual({ ideaEntryDriftPercent: 2 });
    expect(parseTicketSettings("# ideaEntryDriftPercent=5")).toEqual({ ideaEntryDriftPercent: 2 });
    expect(parseTicketSettings("ideaEntryDriftPercent=abc")).toEqual({ ideaEntryDriftPercent: 2 });
    expect(parseTicketSettings("ideaEntryDriftPercent=-1")).toEqual({ ideaEntryDriftPercent: 2 });
  });
});
