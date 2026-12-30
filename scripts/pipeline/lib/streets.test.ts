import { describe, expect, it } from "vitest";
import { NETWORKS } from "../../../src/domain/regions.ts";
import { type Streets, streetsSchema } from "../../../src/domain/schema.ts";
import { extractStreets, isPatchy, overpassQuery, serializeStreets } from "./streets.ts";

type Tags = Record<string, string>;
const node = (id: number, lat: number, lon: number, tags?: Tags) => ({
  type: "node",
  id,
  lat,
  lon,
  ...(tags ? { tags } : {}),
});
const way = (id: number, nodes: number[], tags: Tags) => ({ type: "way", id, nodes, tags });
const SIGNAL = { highway: "traffic_signals" };

/** Straße 1–2–3–4 von Süd nach Nord; 2 ist nur ein Knick, an 3 zweigt Straße 5 ab. 0,001° sind rund 111 m. */
const NODES = [
  node(1, 49.45, 11.05),
  node(2, 49.451, 11.05, SIGNAL),
  node(3, 49.452, 11.05, SIGNAL),
  node(4, 49.453, 11.05),
  node(5, 49.452, 11.06),
];
const answer = (elements: unknown[], extra: object = {}) => ({
  osm3s: { timestamp_osm_base: "2026-12-30T21:00:00Z" },
  elements,
  ...extra,
});
const FETCHED = "2026-12-30T22:00:00+01:00";
const extract = (...ways: unknown[]) => extractStreets(answer([...NODES, ...ways]), "vgn", FETCHED);

/** Abschnitte ausgeschrieben: „Anfang→Ende Meter Art“ mit Breitengrad als Knotenname */
function segments(s: Streets): string[] {
  let lat = 0;
  let lon = 0;
  const names = s.lat.map((d, i) => {
    lat += d;
    lon += s.lon[i] ?? 0;
    return `${lat / 1e5}/${lon / 1e5}`;
  });
  let from = 0;
  return s.to.map((d, i) => {
    from += s.from[i] ?? 0;
    const [road, limit, oneway] = s.kinds[s.kind[i] ?? -1] ?? [];
    return `${names[from]}→${names[from + d]} ${s.meters[i]} m, ${road} ${limit}${oneway ? " Einbahn" : ""}, ${s.signals[i]} Ampeln`;
  });
}

describe("extractStreets (Plan 0095, E1)", () => {
  it("fasst Knicke zusammen, zählt Ampeln unterwegs und merkt sich die an Kreuzungen", () => {
    const s = extract(
      way(10, [1, 2, 3, 4], { highway: "primary", maxspeed: "50" }),
      way(11, [3, 5], { highway: "residential" }),
    );
    expect(segments(s)).toEqual([
      "49.45/11.05→49.452/11.05 222 m, primary 50, 1 Ampeln",
      "49.452/11.05→49.452/11.06 723 m, residential null, 0 Ampeln",
      "49.452/11.05→49.453/11.05 111 m, primary 50, 0 Ampeln",
    ]);
    // Knoten nach Breite, dann Länge: 1, 3, 5, 4 – die Ampel an 3 ist der zweite
    expect(s.lights).toEqual([1]);
    expect(streetsSchema("vgn").safeParse(s).success).toBe(true);
  });

  it("kennt Einbahnstraßen in beiden Schreibweisen, Kreisverkehr und Autobahn", () => {
    const one = (tags: Tags) => segments(extract(way(10, [1, 3], tags)))[0];
    expect(one({ highway: "tertiary", oneway: "yes" })).toMatch(/^49\.45\/.*→49\.452\/.*tertiary null Einbahn/);
    expect(one({ highway: "tertiary", oneway: "-1" })).toMatch(/^49\.452\/.*→49\.45\/.*tertiary null Einbahn/);
    expect(one({ highway: "tertiary", junction: "roundabout" })).toMatch(/Einbahn/);
    expect(one({ highway: "motorway" })).toMatch(/Einbahn/);
    expect(one({ highway: "motorway_link" })).toMatch(/Einbahn/);
    expect(one({ highway: "motorway_link", oneway: "no" })).not.toMatch(/Einbahn/);
    expect(one({ highway: "tertiary", oneway: "no" })).not.toMatch(/Einbahn/);
  });

  it("liest Tempolimits: Zahl, Schritt, ohne Begrenzung, Unbekanntes", () => {
    const limit = (maxspeed: string) => extract(way(10, [1, 3], { highway: "primary", maxspeed })).kinds[0]?.[1];
    expect(limit("30")).toBe(30);
    expect(limit("walk")).toBe(7);
    expect(limit("none")).toBe(130);
    expect(limit("DE:urban")).toBeNull();
    expect(limit("signals")).toBeNull();
    expect(limit("0")).toBeNull();
    expect(limit("500")).toBeNull();
  });

  it("lässt Schleifen auf denselben Knoten und fehlende Knoten weg", () => {
    const s = extract(
      way(10, [1, 3], { highway: "primary" }),
      way(11, [3, 4, 5, 3], { highway: "residential" }),
      way(12, [4, 99], { highway: "residential" }),
    );
    expect(segments(s).map((x) => x.split(" ")[0])).toEqual(["49.45/11.05→49.452/11.05"]);
  });

  it("ein Abbruch von Overpass ist ein Fehler, kein halber Auszug (E2)", () => {
    const remark = { remark: 'runtime error: Query timed out in "recurse" at line 1 after 170 seconds.' };
    const ways = [...NODES, way(10, [1, 3], { highway: "primary" })];
    expect(() => extractStreets(answer(ways, remark), "vgn", FETCHED)).toThrow(/Overpass.*timed out/);
    expect(() => extractStreets(answer([]), "vgn", FETCHED)).toThrow(/keine Straßen/);
    expect(() => extractStreets({ html: "busy" }, "vgn", FETCHED)).toThrow();
  });

  it("nennt Quelle und OSM-Stand", () => {
    expect(extract(way(10, [1, 3], { highway: "primary" })).source).toMatchObject({
      attribution: "© OpenStreetMap-Mitwirkende",
      license: "ODbL 1.0",
      modified: "2026-12-30T22:00:00+01:00",
      fetchedAt: FETCHED,
    });
  });
});

it("Abfrage: alle Straßenarten in der bbox, ohne gesperrte", () => {
  const q = overpassQuery(NETWORKS.vgn.bbox);
  expect(q).toContain("(49.3,10.85,49.65,11.3)");
  expect(q).toContain("motorway|trunk|primary");
  expect(q).toContain('["access"!~"^(private|no)$"]');
});

it("isPatchy: unter 70 % der Abschnitte bleibt der alte Auszug (E2)", () => {
  const of = (n: number) => ({ from: Array.from({ length: n }, () => 0) });
  expect(isPatchy(of(69), of(100))).toBe(true);
  expect(isPatchy(of(70), of(100))).toBe(false);
});

it("serializeStreets: ein Feld je Zeile, verlustfrei", () => {
  const s = extract(way(10, [1, 2, 3, 4], { highway: "primary" }));
  const text = serializeStreets(s);
  expect(JSON.parse(text)).toEqual(s);
  expect(text.split("\n")).toHaveLength(Object.keys(s).length + 3);
});
