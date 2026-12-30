import { describe, expect, it } from "vitest";
import { type SiteData, type SiteOffer, toSiteData } from "./site-data.ts";
import { packSite, type SiteFile, unpackSite } from "./site-file.ts";
import { loadFixtures } from "./test-fixtures.ts";
import { toBerlinIso } from "./time.ts";

const { providers, file } = loadFixtures();
const site = toSiteData(providers, file);
const [first] = site.offers;
if (!first) throw new Error("Fixture");

/** Wie auf dem Weg zum Browser: als Text geschrieben und wieder gelesen */
const viaJson = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const roundTrip = (data: SiteData) => unpackSite(viaJson(packSite(data)));
const withSessions = (sessions: SiteOffer["sessions"]): SiteData => ({
  generatedAt: site.generatedAt,
  offers: [{ ...first, sessions }],
});
const isPacked = ({ offers }: SiteFile) => offers.every((o) => "slots" in o && !("sessions" in o));

describe("angebote.json (Plan 0088, E1)", () => {
  it.each([
    [
      "Wochenreihe über beide Zeitumstellungen",
      [
        { start: "2026-10-20T10:00:00+02:00", end: "2026-10-20T10:45:00+02:00" },
        { start: "2026-10-27T10:00:00+01:00", end: "2026-10-27T10:45:00+01:00" },
        { start: "2027-03-23T10:00:00+01:00", end: "2027-03-23T10:45:00+01:00" },
        { start: "2027-03-30T10:00:00+02:00", end: "2027-03-30T10:45:00+02:00" },
      ],
    ],
    [
      "verschiedene Dauern und Vorbehalt",
      [
        { start: "2026-11-04T09:05:00+01:00", end: "2026-11-04T10:00:00+01:00", maybeOff: "Herbstferien" },
        { start: "2026-11-05T17:30:00+01:00", end: "2026-11-05T19:00:00+01:00" },
        { start: "2026-11-18T17:30:00+01:00", end: "2026-11-18T19:00:00+01:00", maybeOff: "Buß- und Bettag" },
      ],
    ],
    [
      "Ende an einem anderen Tag, auch über den Jahreswechsel",
      [{ start: "2026-12-31T22:00:00+01:00", end: "2027-01-02T00:30:00+01:00" }],
    ],
    [
      "doppelte Stunde: vor und nach dem Zurückstellen",
      [
        { start: "2026-10-25T02:30:00+02:00", end: "2026-10-25T02:15:00+01:00" },
        { start: "2026-10-25T02:30:00+01:00", end: "2026-10-25T03:15:00+01:00" },
      ],
    ],
  ])("%s: kompakt geschrieben und gleich zurück", (_, sessions) => {
    const data = withSessions(sessions);
    expect(isPacked(packSite(data))).toBe(true);
    expect(roundTrip(data)).toEqual(data);
  });

  it.each([
    ["Sekunden", { start: "2026-11-04T09:00:30+01:00", end: "2026-11-04T10:00:30+01:00" }],
    ["UTC", { start: "2026-11-04T08:00:00Z", end: "2026-11-04T09:00:00Z" }],
    ["fremder Offset", { start: "2026-07-01T09:00:00+01:00", end: "2026-07-01T10:00:00+01:00" }],
  ])("was sich nicht genau packen lässt, steht ausgeschrieben da: %s", (_, session) => {
    const data = withSessions([session]);
    expect(packSite(data).offers).toEqual(data.offers);
    expect(roundTrip(data)).toEqual(data);
  });

  it("eine Woche weiter ist immer dieselbe Zahl", () => {
    const [offer] = packSite(
      withSessions([
        { start: "2026-11-04T09:00:00+01:00", end: "2026-11-04T10:00:00+01:00" },
        { start: "2026-11-11T09:00:00+01:00", end: "2026-11-11T10:00:00+01:00" },
        { start: "2026-11-18T09:00:00+01:00", end: "2026-11-18T10:00:00+01:00" },
      ]),
    ).offers;
    expect(offer).toMatchObject({ slots: { gaps: [Date.UTC(2026, 10, 4, 8) / 60_000, 10_080, 10_080], minutes: 60 } });
  });

  it("volle Daten gehen unverändert durch", () => {
    expect(unpackSite(viaJson(site))).toEqual(viaJson(site));
  });

  it("Angebote ohne Lage", () => {
    const { geo: _, ...venue } = first.venue;
    const data: SiteData = { ...site, offersWithoutPlace: [{ ...first, venue }] };
    expect(roundTrip(data)).toEqual(viaJson(data));
    expect("offersWithoutPlace" in roundTrip(withSessions(first.sessions))).toBe(false);
  });

  it("die Zeitregel stimmt mit der Zeitzone Europe/Berlin überein", () => {
    // jede Stunde an den vier Tagen um jede Umstellung, dazu der erste jedes Monats
    const at: number[] = [];
    for (let year = 2020; year <= 2040; year++) {
      for (const month of [2, 9])
        for (let hour = 0; hour < 8 * 24; hour++) at.push(Date.UTC(year, month, 24, hour, 15));
      for (let month = 0; month < 12; month++) at.push(Date.UTC(year, month, 1, 12, 5));
    }
    const sessions = at.map((ms) => ({ start: toBerlinIso(new Date(ms)), end: toBerlinIso(new Date(ms + 60_000)) }));
    expect(isPacked(packSite(withSessions(sessions)))).toBe(true);
  });

  it("der ganze Bestand kommt kompakt und gleich zurück; die echten Bestände prüft der Build", () => {
    expect(isPacked(packSite(site))).toBe(true);
    expect(roundTrip(site)).toEqual(viaJson(site));
  });
});
