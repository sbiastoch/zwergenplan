import { describe, expect, it } from "vitest";
import { withFoundVenues } from "./found-venues.ts";
import { icsContextFor, icsForSeries } from "./ics.ts";
import { SHORT_ID_PATTERN } from "./ids.ts";
import { OffersFile, Venue } from "./schema.ts";
import {
  allOffers,
  hasPlace,
  MIN_ADDRESS,
  type SiteProvider,
  toProviderDirectory,
  toSiteData,
  venueAddress,
} from "./site-data.ts";
import { fixtureKey, loadFixtures } from "./test-fixtures.ts";
import { berlinDate, berlinKey, parseIsoDate, toIcsUtc } from "./time.ts";

describe("toSiteData", () => {
  const { providers, anbieter, file } = loadFixtures();
  const site = toSiteData(providers, file);

  it("ergänzt Anbietername und Ort", () => {
    const pekip = site.offers.find((o) => fixtureKey(o) === "pekip-herbst");
    expect(pekip?.providerName).toBe("Familientreff Beispielhof (fiktiv)");
    expect(pekip?.venue).toEqual({
      name: "Familientreff Beispielhof",
      address: "Beispielstraße 1, 90402 Nürnberg",
      district: "Altstadt",
      geo: { lat: 49.4521, lon: 11.0767 },
    });
  });

  it("nennt nur ein unbekanntes Ende und seit wann der Kurs nicht mehr auf der Seite steht (Plan 0070, E5)", () => {
    const [first] = file.offers;
    if (!first) throw new Error("Fixture");
    const unlistedSince = file.generatedAt;
    const offers = [{ ...first, endKnown: false, unlistedSince }];
    expect(toSiteData(providers, { ...file, offers }).offers[0]).toMatchObject({ endKnown: false, unlistedSince });
  });

  it("reicht den Hinweis zu Ferien, zu denen die Website schweigt, bis zur Oberfläche durch (Plan 0072, E5)", () => {
    const course = file.offers.find((o) => o.format === "kurs");
    if (!course) throw new Error("Fixture");
    const sessions = course.sessions.map((s, i) => (i === 1 ? { ...s, maybeOff: "Herbstferien" } : s));
    const stored = OffersFile.parse({ ...file, offers: [{ ...course, sessions, endMayShift: true }] });
    expect(toSiteData(providers, stored).offers[0]).toMatchObject({ sessions, endMayShift: true });
  });

  it("lässt weg, was nur die Pipeline braucht (Plan 0068, E1)", () => {
    const [first, ...rest] = file.offers;
    if (!first) throw new Error("Fixture");
    const internal = {
      readTitle: "Heute gelesen",
      endKnown: true,
    };
    const stored = OffersFile.parse({ ...file, offers: [{ ...first, ...internal }, ...rest] });
    expect(stored.offers[0]).toMatchObject(internal);
    expect(toSiteData(providers, stored)).toEqual(site);
  });

  it("sortiert chronologisch nach erstem Termin", () => {
    const starts = site.offers.map((o) => Date.parse(o.sessions[0]?.start ?? ""));
    expect(starts).toEqual([...starts].sort((a, b) => a - b));
    expect(site.generatedAt).toBe(file.generatedAt);
  });

  it("entscheidet bei gleichem Beginn nach Titel, erst dann nach ID (Plan 0015 E13)", () => {
    const [a, b] = file.offers as [(typeof file.offers)[0], (typeof file.offers)[0]];
    const same = {
      ...file,
      offers: [
        { ...b, id: "00000000", sessions: a.sessions, title: "Zebra" },
        { ...a, id: "zzzzzzzz", title: "Affe" },
      ],
    };
    expect(toSiteData(providers, same).offers.map((o) => o.title)).toEqual(["Affe", "Zebra"]);
  });

  it("gibt als providerId die publicId des Anbieters aus, nie die Katalog-ID (ADR 0022)", () => {
    const publicIdOf = new Map(anbieter.map((p) => [p.id, p.publicId]));
    for (const [i, o] of site.offers.entries()) {
      expect(o.providerId).toBe(publicIdOf.get(file.offers.find((f) => f.id === o.id)?.providerId ?? ""));
      expect(SHORT_ID_PATTERN.test(o.providerId), `${i}`).toBe(true);
    }
  });

  it("lässt district weg, wenn der Ort keinen hat", () => {
    const [first] = anbieter;
    if (!first) throw new Error("Fixture");
    const { district: _omit, ...venue } = first.venues[0] ?? ({} as never);
    const site2 = toSiteData([{ ...first, venues: [venue] }], {
      ...file,
      offers: file.offers.filter((o) => o.providerId === first.id),
    });
    expect(site2.offers.every((o) => !("district" in o.venue))).toBe(true);
  });

  it("weist ungeprüfte Referenzen ab", () => {
    expect(() => toSiteData([], file)).toThrow("Ungeprüfte Daten");
  });
});

describe("toProviderDirectory (Plan 0010, E6)", () => {
  const { providers, anbieter, file } = loadFixtures();
  const directory = toProviderDirectory(providers, file.generatedAt);

  it("übernimmt den Datenstand von angebote.json", () => {
    expect(directory.generatedAt).toBe(file.generatedAt);
    expect(directory.generatedAt).toBe(toSiteData(providers, file).generatedAt);
  });

  it("enthält nur Anbieter, auch ohne Angebote, nach Name sortiert (de), mit publicId als id (ADR 0022)", () => {
    const publicIdOf = new Map(anbieter.map((p) => [p.id, p.publicId]));
    expect(directory.providers.map((p) => p.id)).toEqual(
      [
        "stadtbibliothek-beispiel",
        "gemeinde-beispiel",
        "familientreff-beispiel",
        "theater-beispiel",
        "musikschule-beispiel",
        "turnverein-beispiel",
      ].map((id) => publicIdOf.get(id)),
    );
    for (const p of directory.providers) expect(SHORT_ID_PATTERN.test(p.id), p.name).toBe(true);
    expect(providers.some((p) => p.role === "aggregator")).toBe(true);
  });

  it("sortiert Umlaute wie im Deutschen", () => {
    const [first] = anbieter;
    if (!first) throw new Error("Fixture");
    const named = ["Bad Beispiel", "Ärztehaus Beispiel", "Apotheke Beispiel"].map((name, i) => ({
      ...first,
      id: `p-${i}`,
      name,
    }));
    expect(toProviderDirectory(named, file.generatedAt).providers.map((p) => p.name)).toEqual([
      "Apotheke Beispiel",
      "Ärztehaus Beispiel",
      "Bad Beispiel",
    ]);
  });

  it("liefert genau die Felder für Eltern, nichts aus der Recherche", () => {
    for (const p of directory.providers) {
      expect(Object.keys(p).sort()).toEqual(["id", "name", "url", "venues"]);
      for (const v of p.venues) {
        expect(Object.keys(v).every((k) => ["name", "address", "district", "geo"].includes(k))).toBe(true);
        // geo je Ort für die Anbieterkarte (Plan 0055, E1), sonst nichts aus der Recherche
        expect(Object.keys(v.geo).sort()).toEqual(["lat", "lon"]);
      }
    }
    // Auf Ebene des Anbieters bleibt die Recherche draußen, auch sein eigenes `geo` (Plan 0055, N14).
    const json = JSON.stringify(directory.providers.map(({ venues: _, ...p }) => p));
    for (const key of [
      "topics",
      "region",
      "programme",
      "notes",
      "geo",
      "ring",
      "availability",
      "verified",
      "coveredBy",
      "role",
    ]) {
      expect(json).not.toContain(`"${key}"`);
    }
  });

  it("kürzt Adressen per venueAddress und lässt district ohne Wert weg", () => {
    const turnverein = directory.providers.find((p) => p.name === "Turnverein Beispiel (fiktiv)");
    const expected: SiteProvider = {
      id: anbieter.find((p) => p.id === "turnverein-beispiel")?.publicId ?? "",
      name: "Turnverein Beispiel (fiktiv)",
      url: "https://example.org/turnverein",
      venues: [
        {
          name: "Turnhalle Beispiel",
          address: "Sportweg 3, 90441 Nürnberg",
          district: "Schweinau",
          geo: { lat: 49.4392, lon: 11.0442 },
        },
        {
          name: "Gymnastikraum Beispiel",
          address: "Am Beispielpark 7, 90480 Nürnberg",
          geo: { lat: 49.4502, lon: 11.1301 },
        },
      ],
    };
    expect(turnverein).toEqual(expected);
    expect(turnverein?.venues[1] && "district" in turnverein.venues[1]).toBe(false);
  });
});

describe("venueAddress", () => {
  it("nutzt dasselbe Adress-Minimum wie das Schema", () => {
    // Die UI darf Zod nicht laden (no-zod-in-client), deshalb steht die Zahl doppelt.
    expect(MIN_ADDRESS).toBe(Venue.shape.address.minLength);
  });

  it("schneidet den Ortsnamen als Präfix ab", () => {
    expect(venueAddress("CVJM-Haus", "CVJM-Haus, Kornmarkt 6, 90402 Nürnberg (Turnhalle 2. UG)")).toBe(
      "Kornmarkt 6, 90402 Nürnberg (Turnhalle 2. UG)",
    );
    expect(venueAddress(" Langwasserbad ", "Langwasserbad,  Breslauer Straße 251, 90471 Nürnberg")).toBe(
      "Breslauer Straße 251, 90471 Nürnberg",
    );
  });

  it("ignoriert Groß- und Kleinschreibung", () => {
    expect(venueAddress("Tabeahaus", "TabeaHaus, Kölner Straße 33, 90419 Nürnberg")).toBe(
      "Kölner Straße 33, 90419 Nürnberg",
    );
  });

  it("schneidet den Ortsnamen als Suffix in Klammern ab", () => {
    expect(
      venueAddress(
        "Haus der Katholischen Stadtkirche",
        "Vordere Sterngasse 1, 90402 Nürnberg (Haus der Katholischen Stadtkirche)",
      ),
    ).toBe("Vordere Sterngasse 1, 90402 Nürnberg");
  });

  it("lässt Teilübereinstimmungen unverändert", () => {
    const eibach = "Gemeindehaus Eibach, Eibacher Hauptstraße 61, 90451 Nürnberg";
    expect(venueAddress("Gemeindehaus Eibach, Kleiner Saal", eibach)).toBe(eibach);
    expect(venueAddress("Gemeindehaus", eibach)).toBe(eibach);
    const thon = "Ökumenisches Gemeindezentrum Thon (evang. Teil, UG), Cuxhavener Straße 54, 90425 Nürnberg";
    expect(venueAddress("Ökumenisches Gemeindezentrum Thon", thon)).toBe(thon);
    const muther = "Mutherstudio, Kraftshofer Hauptstraße 181, 90427 Nürnberg (Zugang Am Kressenstein)";
    expect(venueAddress("Mutherstudio Kraftshof", muther)).toBe(muther);
    expect(venueAddress("Beispielhof", "Beispielstraße 1, 90402 Nürnberg")).toBe("Beispielstraße 1, 90402 Nürnberg");
  });

  it("lässt die Adresse unverändert, wenn sonst weniger als 5 Zeichen blieben", () => {
    expect(venueAddress("Bad", "Bad, Weg")).toBe("Bad, Weg");
    expect(venueAddress("Bad", "Bad (Bad)")).toBe("Bad (Bad)");
    expect(venueAddress("", "Lesegasse 3, 90403 Nürnberg")).toBe("Lesegasse 3, 90403 Nürnberg");
  });
});

describe("toSiteData mit Ortsnamen in der Adresse (H6)", () => {
  const { anbieter, file } = loadFixtures();
  const [first] = anbieter;
  if (!first) throw new Error("Fixture");
  const doubled = first.venues.map((v) => ({ ...v, name: "CVJM-Haus", address: `CVJM-Haus, ${v.address}` }));
  const site = toSiteData([{ ...first, venues: doubled }], {
    ...file,
    offers: file.offers.filter((o) => o.providerId === first.id),
  });
  const [offer] = site.offers;
  if (!offer) throw new Error("Fixture");

  it("wendet venueAddress an", () => {
    expect(offer.venue.name).toBe("CVJM-Haus");
    expect(offer.venue.address).toBe("Beispielstraße 1, 90402 Nürnberg");
  });

  it("nennt den Ort in der ICS-LOCATION genau einmal", () => {
    const ics = icsForSeries(offer, icsContextFor(offer, site.generatedAt)).replaceAll("\r\n ", "");
    const locations = ics.split("\r\n").filter((line) => line.startsWith("LOCATION:"));
    expect(locations.length).toBeGreaterThan(0);
    for (const line of locations) {
      expect(line).toBe("LOCATION:CVJM-Haus\\, Beispielstraße 1\\, 90402 Nürnberg");
    }
  });
});

describe("Angebote ohne Lage (Plan 0086, E4)", () => {
  const { providers, file } = loadFixtures();
  const [first, second] = file.offers;
  if (!first || !second) throw new Error("Fixture");
  const vague = { id: "vager-ort", name: "Sporthalle der Schule" };
  const street = { id: "strasse-ohne-stadt", name: "Turnhalle", address: "Weberstraße 5" };
  const at = (id: string) => (id === first.id ? vague.id : id === second.id ? street.id : undefined);
  const open = {
    ...file,
    offers: file.offers.map((o) => ({ ...o, venueId: at(o.id) ?? o.venueId })),
    venues: { [first.providerId]: [vague], [second.providerId]: [street] },
  };
  if (first.providerId === second.providerId) open.venues = { [first.providerId]: [vague, street] };
  const merged = withFoundVenues(providers, open.venues);
  const site = toSiteData(merged, open);

  it("stehen in einem eigenen Feld, nie in `offers`: Ältere App-Stände stürzten sonst ab", () => {
    expect(site.offers.every(hasPlace)).toBe(true);
    expect(site.offersWithoutPlace?.map((o) => o.id).sort()).toEqual([first.id, second.id].sort());
    expect(site.offers).toHaveLength(file.offers.length - 2);
    const venueOf = (id: string) => site.offersWithoutPlace?.find((o) => o.id === id)?.venue;
    expect(venueOf(first.id)).toEqual({ name: vague.name });
    expect(venueOf(second.id)).toEqual({ name: street.name, address: street.address });
  });

  it("fehlt das Feld, wenn alle eine Lage haben", () => {
    expect("offersWithoutPlace" in toSiteData(providers, file)).toBe(false);
  });

  it("`allOffers` führt beide Listen in der Reihenfolge von `offers` zusammen, auch ohne das Feld", () => {
    expect(allOffers(site).map((o) => o.id)).toEqual(toSiteData(providers, file).offers.map((o) => o.id));
    expect(allOffers({ offers: site.offers })).toEqual(site.offers);
  });

  it("fehlen in der Ortsliste der Anbieter: Das Sheet verlinkt jede Anschrift als Route", () => {
    expect(toProviderDirectory(merged, file.generatedAt)).toEqual(toProviderDirectory(providers, file.generatedAt));
  });

  it("nennen im Kalender nur den Namen, ohne „undefined“ und ohne Koordinate", () => {
    const lines = (id: string) => {
      const offer = allOffers(site).find((o) => o.id === id);
      if (!offer) throw new Error("Fixture");
      return icsForSeries(offer, icsContextFor(offer, site.generatedAt)).replaceAll("\r\n ", "").split("\r\n");
    };
    expect(lines(first.id)).toContain("LOCATION:Sporthalle der Schule");
    expect(lines(second.id)).toContain("LOCATION:Turnhalle\\, Weberstraße 5");
    for (const id of [first.id, second.id])
      expect(lines(id).some((l) => l.startsWith("GEO:") || l.includes("undefined"))).toBe(false);
  });
});

describe("time", () => {
  it("akzeptiert Strings und Date-Objekte", () => {
    const d = new Date("2026-10-25T00:30:00+02:00");
    expect(berlinDate(d)).toEqual({ year: 2026, month: 10, day: 25 });
    expect(toIcsUtc(d)).toBe("20261024T223000Z");
    expect(berlinKey("2026-10-25T02:30:00+01:00")).toBe("20261025T0230");
  });

  it("lehnt Nicht-ISO-Daten ab", () => {
    expect(() => parseIsoDate("2026-1-1")).toThrow("Kein ISO-Datum");
  });
});
