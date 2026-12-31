import { describe, expect, it } from "vitest";
import type { Offer, OpenVenue } from "../../../src/domain/schema.ts";
import { Gaps, gapsOf, gapsSection, openInfos } from "./gaps.ts";

const offer = (over: Partial<Offer> = {}): Offer => ({
  id: "aaaaaaaa",
  providerId: "a",
  venueId: "a-haus",
  title: "Babyschwimmen",
  summary: "Für Babys.",
  category: "wasser",
  topics: ["babyschwimmen"],
  format: "kurs",
  registration: "mit-anmeldung",
  cost: "kostenpflichtig",
  sessions: [{ start: "2026-11-17T10:00:00+01:00", end: "2026-11-17T11:00:00+01:00" }],
  availability: { status: "unbekannt", checkedAt: "2026-11-09T03:00:00+01:00" },
  url: "https://example.org/kurs",
  sourceUrl: "https://example.org/programm",
  ...over,
});
const complete = { price: "12 €", age: { minMonths: 3, maxMonths: 12 }, registration: "ohne-anmeldung" } as const;
const venue = (id: string, geo?: OpenVenue["geo"]): OpenVenue => ({ id, name: id, ...(geo ? { geo } : {}) });

describe("openInfos (Plan 0100, M1)", () => {
  it("nennt, was fehlt", () => {
    expect(openInfos(offer())).toEqual(["price", "age", "places"]);
    expect(openInfos(offer({ cost: "kostenlos" }))).toEqual(["age", "places"]);
    expect(openInfos(offer({ registration: "ohne-anmeldung" }))).toEqual(["price", "age"]);
    expect(openInfos(offer(complete))).toEqual([]);
  });

  it("ein behaltener Kurs hat keine: Die Website nennt ihn nicht mehr", () => {
    expect(openInfos(offer({ unlistedSince: "2026-11-01T03:00:00+01:00" }))).toEqual([]);
  });
});

describe("gapsOf (Plan 0100, M2)", () => {
  const gaps = gapsOf({
    offers: [
      offer(),
      offer({ ...complete, id: "bbbbbbbb", venueId: "a-park" }),
      offer({ id: "cccccccc", providerId: "b", venueId: "b-haus", price: "5 €" }),
      offer({ id: "dddddddd", unlistedSince: "2026-11-01T03:00:00+01:00" }),
    ],
    venues: { a: [venue("a-park")], b: [venue("b-haus", { lat: 49.4, lon: 11 })] },
  });

  it("je Angabe die Zahl und worauf sie sich bezieht, je Anbieter, was fehlt; behaltene Kurse zählen nicht", () => {
    expect(gaps).toEqual({
      infos: {
        price: { missing: 1, of: 3 },
        age: { missing: 2, of: 3 },
        places: { missing: 2, of: 2 },
        location: { missing: 1, of: 3 },
      },
      providers: { a: { price: 1, age: 1, places: 1, location: 1 }, b: { age: 1, places: 1 } },
    });
    expect(Gaps.parse(JSON.parse(JSON.stringify(gaps)))).toEqual(gaps);
  });

  it("der Abschnitt nennt den Unterschied zum Vorstand und die Anbieter, denen am meisten fehlt", () => {
    const before = gapsOf({ offers: [offer(), offer({ price: "5 €" }), offer({ price: "6 €" })] });
    const text = gapsSection(gaps, before).join("\n");
    expect(text).toContain("seit Vornacht");
    expect(text).toContain("| Preis | 1 | 3 | 0 |");
    expect(text).toContain("| Alter | 2 | 3 | -1 |");
    expect(text).toContain("| Lage | 1 | 3 | +1 |");
    expect(text).toContain("a (Preis 1, Alter 1, Plätze 1, Lage 1); b (Alter 1, Plätze 1)");
  });

  it("ohne Vorstand ohne Unterschied, höchstens fünf Anbieter", () => {
    const offers = ["a", "b", "c", "d", "e", "f"].map((providerId) => offer({ providerId }));
    const text = gapsSection(gapsOf({ offers })).join("\n");
    expect(text).toContain("| Preis | 6 | 6 | – |");
    expect(text).toContain("e (");
    expect(text).not.toContain("f (");
  });

  it("fehlt nichts, steht kein Anbieter da", () => {
    expect(gapsSection(gapsOf({ offers: [offer(complete)] })).join("\n")).not.toContain("Am meisten fehlt");
  });
});
