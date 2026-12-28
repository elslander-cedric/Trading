import { afterEach, describe, expect, it, vi } from "vitest";
import { REGISTER_SHOWN_MAX, afmFor, afmName, companyKey, localToIso, parseAfm, parseStori, registerEvidence, registersFor } from "./registers";

vi.mock("server-only", () => ({}));
const now = new Date("2026-12-28T12:00:00Z");

const afmXml = (date: string, id: string, company: string, title: string) =>
  `<vermelding><titel>${title}</titel><inhoud></inhoud><registerdate>${date}</registerdate><formid>${id}</formid><llobjectid></llobjectid><statutairenaam>${company}</statutairenaam><personid></personid><vermelding>${company} - , ${title}</vermelding></vermelding>`;

describe("registersFor", () => {
  it("asks the register of the listing's country, for Stocks only", () => {
    expect(registersFor({ exchange: "ENEXT.BE", type: "Stock" })).toEqual(["stori"]);
    expect(registersFor({ exchange: "AEB", type: "Stock" })).toEqual(["afm"]);
    expect(registersFor({ exchange: "AEB", type: "ETF" })).toEqual([]);
    expect(registersFor({ exchange: "NASDAQ", type: "Stock" })).toEqual([]);
  });
});

describe("localToIso", () => {
  it("follows summer and winter time", () => {
    expect(localToIso(2026, 12, 18, 18, 0)).toBe("2026-12-18T17:00:00.000Z");
    expect(localToIso(2026, 7, 15, 7, 0)).toBe("2026-07-15T05:00:00.000Z");
  });
});

describe("parseStori", () => {
  const id = "00000000-0000-0000-0000-000000000001";
  it("puts the filing type before the title, prefers English and sorts newest first", () => {
    const rows = [
      { reportingTopicName: "Quarterly information", datePublication: "2026-11-12T07:00:00.43", documentTitle: "", mainDocuments: [{ fileDataId: "x", language: "nl", title: "NL.pdf" }, { fileDataId: id, language: "en", title: "3Q report.pdf" }] },
      { reportingTopicName: "Inside information", datePublication: "2026-12-01T18:00:00", mainDocuments: [] },
      { reportingTopicName: "No date" },
    ];
    expect(parseStori({ storiResultItems: rows })).toEqual([
      { time: "2026-12-01T17:00:00.000Z", title: "Inside information", url: null },
      { time: "2026-11-12T06:00:00.000Z", title: "Quarterly information: 3Q report", url: `https://webapi.fsma.be/api/v1/en/stori/download?fileDataId=${id}` },
    ]);
    expect(() => parseStori({})).toThrow();
  });
});

describe("AFM", () => {
  const xml = afmXml("12/28/2026 6:59:55 AM", "C2612-1", "Voorbeeld Holding N.V.", "Sales &amp; profit up €5") + afmXml("12/24/2026 12:30:00 PM", "C2612-2", "Voorbeeld N.V.", "Other company") + "<vermelding><titel>Cut off";

  it("reads whole rows with their time and link", () => {
    const rows = parseAfm(xml);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({
      time: "2026-12-28T05:59:55.000Z",
      title: "Sales & profit up €5",
      company: "Voorbeeld Holding N.V.",
      url: "https://www.afm.nl/en/sector/registers/meldingenregisters/openbaarmaking-voorwetenschap/details?id=C2612-1",
    });
    expect(rows[1].time).toBe("2026-12-24T11:30:00.000Z");
  });

  it("matches whole names only, whatever the legal form's spelling", () => {
    expect(afmFor(parseAfm(xml), "VOORBEELD HOLDING NV")).toHaveLength(1);
    expect(afmFor(parseAfm(xml), "VOORBEELD")).toMatchObject([{ title: "Other company" }]);
    expect(companyKey("WOLTERS KLUWER")).toBe(companyKey("Wolters Kluwer N.V."));
    expect(companyKey("HEINEKEN NV")).not.toBe(companyKey("Heineken Holding N.V."));
    expect(afmName({ conid: 240486295, name: "KONINKLIJKE AHOLD DELHAIZE N" })).toBe("Koninklijke Ahold Delhaize N.V.");
  });
});

describe("registerEvidence", () => {
  it("caps the list, keeps the window and says what it searched for when empty", () => {
    const announcements = Array.from({ length: REGISTER_SHOWN_MAX + 2 }, (_, i) => ({ time: `2026-12-${String(27 - i).padStart(2, "0")}T08:00:00.000Z`, title: `A${i}`, url: null }));
    const items = registerEvidence([{ register: "afm", lookedFor: "X", outcome: { state: "ok", announcements } }], now, "UTC");
    expect(items).toHaveLength(REGISTER_SHOWN_MAX + 1);
    expect(items[0]).toMatchObject({ step: "news", value: "A0", source: "AFM register (Netherlands), company announcement" });
    expect(items.at(-1)?.value).toBe("2 more not shown");
    const old = [{ time: "2026-01-01T08:00:00.000Z", title: "Old", url: null }];
    expect(registerEvidence([{ register: "stori", lookedFor: "BE0000000000", outcome: { state: "ok", announcements: old } }], now)[0].value).toBe("None found for BE0000000000");
  });
});

describe("share buyback notices", () => {
  it("shows the newest and counts the rest", () => {
    const a = (day: number, title: string) => ({ time: `2026-12-${day}T08:00:00.000Z`, title, url: null });
    const announcements = [a(22, "Progress on share buyback programme"), a(18, "Takeover"), a(15, "Transaction in Own Shares"), a(10, "Share Buy Back 53")];
    const items = registerEvidence([{ register: "afm", lookedFor: "X", outcome: { state: "ok", announcements } }], now, "UTC");
    expect(items.map((i) => i.value)).toEqual(["Progress on share buyback programme", "Takeover", "2 older not shown"]);
  });
});

describe("gatherRegisterEvidence", () => {
  afterEach(() => vi.unstubAllGlobals());
  const instrument = { conid: 1, symbol: "VB", name: "VOORBEELD NV", exchange: "AEB", currency: "EUR", type: "Stock" as const };

  it("reads rows split over chunks and stops the download past the window", async () => {
    const xml = "<register>" + afmXml("12/20/2026 9:00:00 AM", "C1", "Voorbeeld N.V.", "Résultats") + afmXml("1/2/2026 9:00:00 AM", "C2", "Voorbeeld N.V.", "Old");
    const bytes = new TextEncoder().encode(xml + "<vermelding><titel>");
    let sent = 0;
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array<ArrayBuffer>>({
      pull(c) {
        if (sent < bytes.length) c.enqueue(bytes.slice(sent, (sent += 7)));
        else c.enqueue(new TextEncoder().encode("never ends "));
      },
      cancel,
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(body)));
    const { gatherRegisterEvidence } = await import("./registers-gather");
    expect((await gatherRegisterEvidence(instrument, now)).map((i) => i.value)).toEqual(["Résultats"]);
    expect(cancel).toHaveBeenCalled();
  });
});
