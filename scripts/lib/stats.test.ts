import { describe, expect, it } from "vitest";
import type { MergedProvider } from "../../src/domain/found-venues.ts";
import { NETWORKS, type NetworkId } from "../../src/domain/regions.ts";
import type { SiteOffer } from "../../src/domain/site-data.ts";
import { addDays, fromBerlinLocal } from "../../src/domain/time.ts";
import { type StatsInput, statsOf } from "./stats.ts";

/** Mittwoch; die erste volle Woche beginnt am Montag, 11.1.2027 */
const NOW = "2027-01-06T05:00:00+01:00";
const JOBST = { lat: 49.462, lon: 11.123 };

function session(day: string, time = "10:00") {
  const start = fromBerlinLocal(`${day}T${time}`);
  return { start, end: new Date(Date.parse(start) + 3_600_000).toISOString() };
}
const weekly = (from: string, weeks: number, time?: string) =>
  Array.from({ length: weeks }, (_, i) => session(addDays(from, 7 * i), time));

let nextId = 0;
// Cast: nur die Felder, die stats.ts liest; ein volles Angebot trüge ein Dutzend mehr
const offer = (o: Partial<SiteOffer> & { status?: string } = {}): SiteOffer => {
  const { status = "frei", ...rest } = o;
  nextId += 1;
  return {
    id: `o${nextId}`,
    title: `Angebot ${nextId}`,
    providerId: "p1",
    format: "kurs",
    category: "wasser",
    registration: "mit-anmeldung",
    cost: "kostenpflichtig",
    availability: { status, checkedAt: NOW },
    sessions: [session("2027-01-12")],
    venue: { name: "Ort", address: "Weg 1", geo: JOBST },
    ...rest,
  } as unknown as SiteOffer;
};
const provider = (id: string, region = "nuernberg", more: object = {}): MergedProvider =>
  ({
    id: `katalog-${id}`,
    publicId: id,
    role: "anbieter",
    region,
    name: `Anbieter ${id}`,
    availability: { shown: "ja", how: "GEHEIM" },
    verified: "2027-01-01",
    notes: ["GEHEIM"],
    ...more,
  }) as unknown as MergedProvider;

const input = (offers: SiteOffer[], more: Partial<StatsInput> = {}): StatsInput => ({
  network: "vgn",
  providers: [provider("p1")],
  site: {
    generatedAt: NOW,
    // Cast: mit Lage heißt hier mit `geo`, wie in `hasPlace`
    offers: offers.filter((o) => o.venue.geo) as StatsInput["site"]["offers"],
    offersWithoutPlace: offers.filter((o) => !o.venue.geo),
  },
  reachFrom: () => undefined,
  ...more,
});
function city(offers: SiteOffer[], more?: Partial<StatsInput>) {
  const [first] = statsOf([input(offers, more)]).cities;
  if (!first) throw new Error("keine Stadt");
  return first;
}
const times = (n: number, status: string, more: Partial<SiteOffer> = {}) =>
  Array.from({ length: n }, () => offer({ status, ...more }));

describe("Plätze (E3)", () => {
  it("Warteliste ist voll, wenige ist frei, ohne Anmeldung zählt nicht", () => {
    const c = city([
      ...times(1, "ausgebucht"),
      ...times(1, "warteliste"),
      ...times(2, "frei"),
      ...times(1, "wenige"),
      ...times(5, "unbekannt"),
      ...times(1, "ohne-anmeldung"),
      ...times(1, "unbekannt", { registration: "ohne-anmeldung" }),
    ]);
    expect(c.places).toEqual({ n: 10, full: 2, free: 3, unknown: 5 });
    expect(c.known.places).toEqual({ known: 5, of: 10 });
    expect(c.offers).toBe(12);
    expect(c.topics).toEqual([{ label: "Wasser", offers: 12, places: { n: 10, full: 2, free: 3, unknown: 5 } }]);
  });
});

describe("welche Angebote zählen (E3)", () => {
  const started = { sessions: [session("2027-01-05"), session("2027-01-12")] };
  it("abgelaufene und begonnene Kurse mit Anmeldung nicht, begonnene ohne Anmeldung schon", () => {
    const c = city([
      offer(),
      offer({ sessions: [session("2027-01-05")] }),
      offer(started),
      offer({ ...started, registration: "ohne-anmeldung" }),
    ]);
    expect(c.offers).toBe(2);
    expect(c.sessionsPerWeek).toBe(0);
  });

  it("ohne Lage zählt überall außer bei den Stadtteilen", () => {
    const c = city([offer(), offer({ venue: { name: "Irgendwo" } })]);
    expect(c.offers).toBe(2);
    expect(c.places.n).toBe(2);
    expect(c.known.location).toEqual({ known: 1, of: 2 });
    expect(c.farOff + c.districts.reduce((n, d) => n + d.here, 0)).toBe(1);
  });
});

describe("Termine pro Woche (E3)", () => {
  it("Median über acht volle Wochen: zwei leere Ferienwochen stören nicht", () => {
    const days = [0, 1, 2, 5, 6, 7].map((w) => addDays("2027-01-11", 7 * w));
    const c = city([
      offer({ sessions: days.map((d) => session(d)) }),
      offer({ sessions: days.map((d) => session(d, "16:00")) }),
    ]);
    expect(c.sessionsPerWeek).toBe(2);
    expect(c.heat[0]).toEqual([1, 0, 1]);
    expect(c.heatSpan).toEqual(["2027-01-11", "2027-02-21"]);
  });

  it("die Woche beginnt am Berliner Montag, auch über die Zeitumstellung", () => {
    const offers = [
      offer({ sessions: weekly("2027-03-14", 1, "23:30") }),
      offer({ sessions: weekly("2027-03-15", 8, "00:30") }),
    ] as StatsInput["site"]["offers"];
    const c = city([], { site: { generatedAt: "2027-03-10T05:00:00+01:00", offers } });
    expect(c.sessionsPerWeek).toBe(1);
    expect(c.heat[0]).toEqual([1, 0, 0]);
    expect(c.heat[6]).toEqual([0, 0, 0]);
  });

  it("zählt Kurse, deren Ende niemand nennt", () => {
    expect(city([offer(), offer({ endKnown: false })]).openEnded).toBe(1);
  });
});

describe("Stadtteile (E3)", () => {
  it("nächster Punkt; über 2,5 km keiner; ohne Halt keine Angabe statt 0", () => {
    const c = city([offer(), offer({ venue: { name: "weit", address: "x", geo: { lat: 49.31, lon: 10.86 } } })], {
      reachFrom: (d) => (d.id === "altstadt" ? () => ({ kind: "oepnv", minutes: 30, byFoot: false }) : undefined),
    });
    expect(c.districts.filter((d) => d.here > 0)).toHaveLength(1);
    expect(c.farOff).toBe(1);
    expect(c.districts.find((d) => d.name === "Altstadt")?.reach).toEqual([0, 2, 2]);
    expect(c.districts.find((d) => d.name === "Buch")?.reach).toBeUndefined();
  });

  it("im Stadtteil entscheidet die Lage, nicht die Stadt des Anbieters", () => {
    const poppenreuth = { name: "Pfarrscheune", address: "x", geo: { lat: 49.4819, lon: 11.0147 } };
    const { cities } = statsOf([
      input([offer(), offer({ venue: poppenreuth }), offer({ providerId: "f" })], {
        providers: [provider("p1"), provider("f", "fuerth")],
      }),
    ]);
    expect(cities[1]?.districts.find((d) => d.name === "Poppenreuth")?.here).toBe(1);
    expect(cities[0]?.offers).toBe(2);
    expect(cities[0]?.districts.reduce((n, d) => n + d.here, 0)).toBe(2);
    expect(cities[0]?.farOff).toBe(0);
  });

  it("erreichbar zählt alle Städte des Netzes", () => {
    const file = statsOf([
      input([offer(), offer({ providerId: "f" })], {
        providers: [provider("p1"), provider("f", "fuerth")],
        reachFrom: () => () => ({ kind: "oepnv", minutes: 5, byFoot: true }),
      }),
    ]);
    expect(file.cities.map((c) => [c.name, c.offers, c.districts[0]?.reach])).toEqual([
      ["Nürnberg", 1, [2, 2, 2]],
      ["Fürth", 1, [2, 2, 2]],
    ]);
    expect(file.cities[1]?.reachCities).toEqual(["Nürnberg", "Fürth"]);
  });
});

describe("Alter, Preis, Katalog", () => {
  it("Alter je Monat, Grenzen zählen mit; ohne Angabe fehlt es", () => {
    const c = city([offer({ age: { minMonths: 3, maxMonths: 12 } } as Partial<SiteOffer>), offer()]);
    expect([c.ages[2], c.ages[3], c.ages[12], c.ages[13]]).toEqual([0, 1, 1, 0]);
    expect(c.ages).toHaveLength(37);
    expect(c.known.age).toEqual({ known: 1, of: 2 });
  });

  it("Anbieter ohne Angebote mit Grund, alte Einträge, größter Anbieter", () => {
    const started = [session("2027-01-05"), session("2027-01-12")];
    const c = city([offer(), offer(), offer({ providerId: "p2" }), offer({ providerId: "p6", sessions: started })], {
      providers: [
        provider("p1"),
        provider("p2", "nuernberg", { verified: "2026-10-01" }),
        provider("p3", "nuernberg", { skipCrawl: { reason: "GEHEIM", since: "2026-01-01" } }),
        provider("p4", "nuernberg", { coveredBy: "x" }),
        provider("p5"),
        provider("p6"),
      ],
    });
    expect(c.empty).toEqual([
      { name: "Anbieter p3", reason: "nicht-gelesen" },
      { name: "Anbieter p4", reason: "sammelkalender" },
      { name: "Anbieter p5", reason: "nichts-gefunden" },
      { name: "Anbieter p6", reason: "laeuft-schon" },
    ]);
    expect([c.providers, c.activeProviders, c.oldEntries]).toEqual([6, 2, 1]);
    expect(c.largest).toEqual({ name: "Anbieter p1", offers: 2 });
  });
});

describe("Städte (E3)", () => {
  const withNetwork = (network: NetworkId, region: string) =>
    input([offer()], { network, providers: [provider("p1", region)] });

  it("nur öffentliche Netze, nach Einwohnern; eine leere Stadt fehlt", () => {
    const hidden = (Object.keys(NETWORKS) as NetworkId[]).filter((n) => !NETWORKS[n].isPublic);
    const file = statsOf([
      withNetwork("oldenburg", "oldenburg"),
      withNetwork("vrr", "duesseldorf"),
      ...hidden.map((n) => withNetwork(n, "potsdam")),
    ]);
    expect(file.cities.map((c) => c.id)).toEqual(["duesseldorf", "oldenburg"]);
    expect(statsOf([input([offer()])]).cities.map((c) => c.id)).toEqual(["nuernberg"]);
  });
});

describe("Die drei größten Lücken (Plan 0093, E2)", () => {
  const providers = [provider("p1"), provider("p2", "nuernberg", { availability: { shown: "teilweise", how: "" } })];
  it("ein Anbieter und eine Angabe je Lücke, die mit den meisten Angeboten zuerst", () => {
    const age = { minMonths: 0, maxMonths: 12 };
    const price = "10 €";
    const c = city(
      [
        // p1: Alter fehlt bei allen fünf, Plätze bei dreien, Preis bei einem kostenpflichtigen
        ...times(3, "unbekannt", { price }),
        ...times(1, "frei", { price }),
        ...times(1, "frei"),
        // p2: Plätze fehlen bei vieren; ohne Anmeldung und kostenlos zählt nicht als Lücke
        ...times(4, "unbekannt", { providerId: "p2", age, price }),
        ...times(6, "ohne-anmeldung", { providerId: "p2", age, cost: "kostenlos", registration: "ohne-anmeldung" }),
      ].map((o) => ({ ...o, format: "regelmaessig" })),
      { providers },
    );
    expect(c.gaps).toEqual([
      { provider: "Anbieter p1", info: "age", missing: 5 },
      { provider: "Anbieter p2", info: "places", missing: 4 },
      { provider: "Anbieter p1", info: "places", missing: 3, onSite: true },
    ]);
  });
  it("bei gleicher Zahl nach Name, dann Plätze vor Alter vor Preis", () => {
    const offers = ["p2", "p1"].flatMap((providerId) => times(2, "unbekannt", { providerId, format: "regelmaessig" }));
    expect(city(offers, { providers }).gaps.map((g) => [g.provider, g.info])).toEqual([
      ["Anbieter p1", "places"],
      ["Anbieter p1", "age"],
      ["Anbieter p1", "price"],
    ]);
  });
  it("ohne Lücke bleibt die Liste leer", () => {
    const full = { age: { minMonths: 0, maxMonths: 12 }, price: "10 €" };
    expect(city([offer({ ...full, format: "regelmaessig" })]).gaps).toEqual([]);
  });
});

it("veröffentlicht nichts aus der Recherche (E5)", () => {
  const all = statsOf([input([offer()], { providers: [provider("p1"), provider("p2")] })]);
  expect(JSON.stringify(all)).not.toMatch(/GEHEIM|katalog-/);
});

it("ohne eine einzige Stadt scheitert der Build", () => {
  expect(() => statsOf([input([])])).toThrow(/keine Stadt/);
});
