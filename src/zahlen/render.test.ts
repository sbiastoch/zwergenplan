import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { average, type Choice, firstChoice, knownPercent, minutesShown, PARTS, page, placesText } from "./render.ts";
import type { CityStats, Places, ZahlenFile } from "./types.ts";

const places = (full: number, free: number, unknown: number): Places => ({
  n: full + free + unknown,
  full,
  free,
  unknown,
});
const all = (n: number) => ({ known: n, of: n });
const CITY: CityStats = {
  id: "nuernberg",
  name: "Nürnberg",
  population: 100_000,
  beyondCity: false,
  offers: 20,
  sessionsPerWeek: 10,
  openEnded: 0,
  places: places(4, 6, 10),
  districts: [
    { name: "Nord", lat: 49.5, lon: 11, here: 0, reach: [1, 5, 9] },
    { name: "Süd", lat: 49.4, lon: 11.1, here: 7, reach: [2, 3, 9] },
  ],
  reachCities: ["Nürnberg"],
  farOff: 0,
  heat: Array.from({ length: 7 }, (_, d): [number, number, number] => (d === 0 ? [3, 0, 0.5] : [0, 0, 0])),
  heatSpan: ["2027-01-11", "2027-02-07"],
  ages: Array.from({ length: 37 }, (_, m) => (m >= 10 ? 8 : 0)),
  topics: [{ label: "Musik & Singen", offers: 20, places: places(4, 6, 10) }],
  free: 5,
  withoutRegistration: 0,
  freeAndWithout: 0,
  known: { places: { known: 10, of: 20 }, age: { known: 16, of: 20 }, price: all(0), end: all(3), location: all(20) },
  providers: 3,
  activeProviders: 2,
  oldEntries: 0,
  largest: { name: "Studio X (ehem. Y)", offers: 10 },
  empty: [],
};
const file = (cities: CityStats[], more: Partial<ZahlenFile> = {}): ZahlenFile => ({
  cities,
  networks: [{ cities: ["Nürnberg"], generatedAt: "2027-01-06T05:00:00+01:00", timetable: "VGN" }],
  gaps: [],
  ...more,
});
const OTHER: CityStats = { ...CITY, id: "fuerth", name: "Fürth", offers: 10, topics: [] };
const EMPTY: CityStats = {
  ...CITY,
  id: "oldenburg",
  name: "Oldenburg",
  offers: 1,
  sessionsPerWeek: 0,
  places: places(0, 0, 0),
  districts: [],
  heat: CITY.heat.map(() => [0, 0, 0]),
  ages: CITY.ages.map(() => 0),
  topics: [],
  known: { places: all(0), age: { known: 0, of: 1 }, price: all(0), end: all(0), location: { known: 0, of: 1 } },
};
const choose = (z: ZahlenFile, o: Partial<Choice> = {}): Choice => ({ ...firstChoice(z), ...o });

describe("Anteile (E4)", () => {
  it("Spanne ab zehn Angeboten, darunter die Zahlen", () => {
    expect(placesText(places(2, 3, 5))).toBe("20 bis 70&nbsp;% voll");
    expect(placesText(places(5, 5, 0))).toBe("50&nbsp;% voll");
    expect(placesText(places(2, 3, 4))).toBe("2 von 9 voll, 4 unbekannt");
    expect(placesText(places(0, 0, 0))).toBe("keine Anmeldung nötig");
  });
  it("100 % nur, wenn nichts fehlt, 0 % nur, wenn alles fehlt", () => {
    expect(knownPercent({ known: 999, of: 1000 })).toBe(99);
    expect(knownPercent(all(1000))).toBe(100);
    expect(knownPercent({ known: 1, of: 1000 })).toBe(1);
    expect(knownPercent({ known: 0, of: 1000 })).toBe(0);
  });
});

describe("Schnitt (E3)", () => {
  it("ungewichtet, erst ab zwei Städten, ohne Städte ohne Angabe", () => {
    expect(average(file([CITY, OTHER]), (c) => c.offers)).toBe(15);
    expect(average(file([CITY]), (c) => c.offers)).toBeUndefined();
    expect(average(file([CITY, EMPTY]), (c) => (c.places.n ? 1 : undefined))).toBeUndefined();
  });
  it("eine Stadt allein nennt keinen Schnitt", () => {
    const z = file([CITY]);
    // „Im Schnitt zählt jede Stadt gleich viel“ steht in der Fußzeile
    expect(page(z, choose(z), "/").split("<footer>")[0]).not.toContain("Schnitt");
    const two = file([CITY, OTHER]);
    expect(page(two, choose(two), "/")).toContain("Schnitt aller Städte: 1,5");
  });
});

describe("Kennzahlen mit Vorbehalt (E3)", () => {
  it("Termine sind Mindestwerte, sobald ein Kurs ohne Ende dabei ist", () => {
    const z = file([{ ...CITY, openEnded: 2 }]);
    expect(PARTS.supply(z, choose(z, { measure: "termine" }))).toContain("Mindestwerte");
    expect(PARTS.supply(z, choose(z))).not.toContain("Mindestwerte");
    expect(PARTS.supply(file([CITY]), choose(z, { measure: "termine" }))).not.toContain("Mindestwerte");
  });
  it("Einwohner nur der Stadt, Angebote auch aus dem Landkreis: steht in der Fußzeile", () => {
    const z = file([{ ...CITY, beyondCity: true }]);
    expect(page(z, choose(z), "/")).toContain("bei Nürnberg zählen Angebote aus dem angrenzenden Landkreis mit");
  });
});

describe("Stadtteile", () => {
  const z = file([CITY]);
  it("wählt den mit dem meisten Angebot vor, je nach Zeit und Umfang", () => {
    expect(PARTS.districtPick(z, choose(z))).toContain("<h3>Nord</h3>");
    expect(PARTS.districtPick(z, choose(z, { minutes: "0" }))).toContain("<h3>Süd</h3>");
    expect(PARTS.districtPick(z, choose(z, { district: "Süd" }))).toContain("<h3>Süd</h3>");
    expect(PARTS.districtSelect(z, choose(z, { district: "Süd" }))).toContain("<option selected>Süd</option>");
  });
  it("ohne Halt steht „k. A.“ statt 0", () => {
    const [north, south] = CITY.districts;
    if (!north || !south) throw new Error("Vorlage");
    const { reach: _, ...without } = north;
    const some = file([{ ...CITY, districts: [without, south] }]);
    expect(PARTS.districtPick(some, choose(some, { district: "Nord" }))).toContain("<b>k. A.</b> in 30 Min.");
    expect(PARTS.districtMap(some, choose(some))).toContain("keine Angabe");
    const { reach: __, ...alsoWithout } = south;
    const none = file([{ ...CITY, districts: [without, alsoWithout] }]);
    expect(minutesShown(none, choose(none))).toBe(false);
    expect(PARTS.districtRank(none, choose(none))).toContain("Die meisten Angebote vor Ort");
    expect(PARTS.districtNote(none, choose(none))).not.toContain("Erreichbar");
  });
  it("nennt alle Stadtteile, die gemeinsam zählen", () => {
    const both = file([{ ...CITY, reachCities: ["Nürnberg", "Fürth"], farOff: 2 }]);
    const note = PARTS.districtNote(both, choose(both));
    expect(note).toContain("Nürnberg und Fürth zusammen");
    expect(note).toContain("2 Angebote liegen weiter als 2,5 km");
  });
});

describe("Karte: Namen verdecken nichts (Plan 0091, F2)", () => {
  /** Kästen der Namen aus dem SVG, Breite wie in render.ts geschätzt */
  const labelsOf = (svg: string) =>
    [...svg.matchAll(/<text x="([\d.-]+)" y="([\d.-]+)" text-anchor="(\w+)">([^<]+)</g)].map(
      ([, x, y, anchor, name]) => {
        const w = (name ?? "").length * 7.4;
        const left = Number(x) - (anchor === "start" ? 0 : anchor === "end" ? w : w / 2);
        return { name, left, right: left + w, top: Number(y) - 13.5, bottom: Number(y) + 4.5 };
      },
    );
  const dotsOf = (svg: string) =>
    [...svg.matchAll(/<circle cx="([\d.]+)" cy="([\d.]+)" r="(\d+)"/g)].map((m) => ({
      x: Number(m[1]),
      y: Number(m[2]),
      // mit halber Kontur (zahlen.css): gewählt 3,5, sonst 1,5
      r: Number(m[3]) + (Number(m[3]) > 7 ? 1.75 : 0.75),
    }));
  const grid = (n: number, gap: number) =>
    Array.from({ length: n * n }, (_, i) => ({
      name: `Stadtteil ${i}`,
      lat: 49.4 + gap * Math.floor(i / n),
      lon: 11 + gap * (i % n),
      here: i + 1,
    }));
  it.each([
    ["locker", grid(3, 0.05), "Stadtteil 4"],
    ["gewählt am oberen Rand", grid(3, 0.05), "Stadtteil 7"],
    ["gewählt am unteren Rand", grid(3, 0.05), "Stadtteil 1"],
    ["dicht", grid(9, 0.01), "Stadtteil 40"],
  ])("%s", (_, districts, district) => {
    const z = file([{ ...CITY, districts }]);
    const svg = PARTS.districtMap(z, choose(z, { district }));
    const height = Number(svg.match(/viewBox="0 0 300 (\d+)"/)?.[1]);
    const labels = labelsOf(svg);
    // im dichten Feld ist um den gewählten kein Platz
    expect(labels.some((l) => l.name === district)).toBe(districts.length === 9);
    expect(svg.match(/<circle[^>]*>/g)?.at(-1)).toContain(' on"');
    for (const l of labels) {
      expect(l.left).toBeGreaterThanOrEqual(-0.1);
      expect(l.right).toBeLessThanOrEqual(300.1);
      expect(l.top).toBeGreaterThanOrEqual(-0.1);
      expect(l.bottom).toBeLessThanOrEqual(height + 0.1);
      for (const d of dotsOf(svg)) {
        const apart = l.right <= d.x - d.r || l.left >= d.x + d.r || l.bottom <= d.y - d.r || l.top >= d.y + d.r;
        expect(apart, `${l.name} auf Punkt ${d.x}/${d.y}`).toBe(true);
      }
    }
  });
});

describe("Altersdiagramm und Themen (Plan 0091)", () => {
  const two = file([CITY, OTHER]);
  const one = file([CITY]);
  it("Schnitt als eine Stufenlinie mit Saum, erst ab zwei Städten (F5)", () => {
    const html = PARTS.age(two, choose(two));
    const paths = [...html.matchAll(/<path d="([^"]+)"/g)].map((m) => m[1] ?? "");
    expect(paths).toHaveLength(2);
    expect(paths[0]).toBe(paths[1]);
    expect(paths[0]?.match(/H/g)).toHaveLength(37);
    expect(paths[0]).toMatch(/H37$/);
    expect(html).toContain("Schnitt aller Städte");
    expect(PARTS.age(one, choose(one))).not.toMatch(/<svg|Schnitt/);
  });
  it("Zahl der Angebote unter dem Balken, Spanne erst ab zehn mit Anmeldung (F6)", () => {
    const html = PARTS.topics(two, choose(two));
    expect(html).toContain("20 Angebote, 100&nbsp;% aller");
    expect(html).toContain("<b>20 bis 70&nbsp;% voll</b>");
    const few = file([{ ...CITY, topics: [{ label: "Wasser", offers: 9, places: places(1, 2, 6) }] }]);
    expect(PARTS.topics(few, choose(few))).toContain("9 Angebote, 45&nbsp;% aller");
    expect(PARTS.topics(few, choose(few))).not.toContain("voll");
  });
});

describe("Tabellen je Stadt (Plan 0091, F1)", () => {
  it("eine Zeile je Stadt, der Schnitt erst ab zwei", () => {
    const rows = (z: ZahlenFile) => [...page(z, choose(z), "/").matchAll(/<th scope="row">([^<]+)</g)].map((m) => m[1]);
    const days = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
    expect(rows(file([CITY]))).toEqual([...days, "Nürnberg", "Nürnberg"]);
    expect(rows(file([CITY, OTHER]))).toEqual([...days, "Nürnberg", "Fürth", "Schnitt", "Nürnberg", "Fürth"]);
  });
});

describe("Datenqualität (E5)", () => {
  it("nennt den Hebel nur, wenn es einen gibt", () => {
    const lever = {
      provider: "efa – Werk",
      city: "Nürnberg",
      unknown: 8,
      cityUnknown: 10,
      places: CITY.places,
      points: 40,
    };
    const z = file([CITY], { lever });
    expect(page(z, choose(z), "/")).toContain("von 50 auf 10 Prozentpunkte");
    expect(page(file([CITY]), choose(z), "/")).not.toContain("größten Unterschied");
  });
});

describe("ganze Seite", () => {
  it("escapet Namen aus dem Katalog", () => {
    const evil = `<img src=x onerror="a">&`;
    const z = file(
      [{ ...CITY, largest: { name: evil, offers: 1 }, empty: [{ name: evil, reason: "nichts-gefunden" }] }],
      {
        gaps: [{ provider: evil, city: "Nürnberg", unknown: 1, shown: "ja" }],
      },
    );
    const html = page(z, choose(z), "/");
    expect(html).not.toContain("<img");
    expect(html.match(/&lt;img src=x onerror=&quot;a&quot;&gt;&amp;/g)).toHaveLength(3);
  });

  it.each([
    ["eine Stadt ohne Kurse, Themen und Stadtteile", file([EMPTY])],
    ["dazu eine volle", file([CITY, EMPTY])],
    [
      "fünf Städte",
      file([
        CITY,
        OTHER,
        EMPTY,
        { ...OTHER, id: "potsdam", name: "Potsdam" },
        { ...OTHER, id: "duesseldorf", name: "Düsseldorf" },
      ]),
    ],
  ])("steht ohne NaN und undefined: %s", (_, z) => {
    for (const { id, name } of z.cities) {
      for (const measure of ["angebote", "termine"] as const)
        for (const scope of ["erreichbar", "stadtteil"] as const) {
          const html = page(z, choose(z, { city: id, measure, scope }), "/");
          expect(html).not.toMatch(/NaN|undefined|Infinity/);
          expect(html).toContain(`data-value="${id}" aria-pressed="true">${name}</button>`);
        }
    }
  });
});

it("Darstellung vor dem ersten Paint: dasselbe Skript wie in index.html (ADR 0059)", () => {
  const theme = (path: string) =>
    [...readFileSync(new URL(path, import.meta.url), "utf8").matchAll(/<script>([\s\S]*?)<\/script>/g)]
      .map((m) => m[1])
      .find((s) => s?.includes("zwergenplan.darstellung"));
  expect(theme("./index.html")).toBeDefined();
  expect(theme("./index.html")).toBe(theme("../../index.html"));
});
