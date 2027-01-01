import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { GeoPoint } from "../../src/domain/geo.ts";
import { type Streets, streetsSchema } from "../../src/domain/schema.ts";
import { NO_MINUTES } from "../../src/domain/transit.ts";
import { buildDriveTable, driveGates, reachableShare } from "./streets.ts";

type Kind = Streets["kinds"][number];
const delta = (v: readonly number[]) => v.map((x, i) => x - (v[i - 1] ?? 0));

/** Knoten auf einer Linie nach Norden, 0,01° (rund 1,1 km) auseinander; Abschnitte [von, nach, Meter, Art, Ampeln] */
function streets(
  nodes: number,
  segments: Array<[number, number, number, Kind, number?]>,
  lights: number[] = [],
): Streets {
  const sorted = [...segments].sort((a, b) => a[0] - b[0]);
  return {
    source: {
      attribution: "Test",
      title: "Test",
      url: "https://example.org/",
      license: "Test",
      licenseUrl: "https://example.org/",
      modified: "2026-12-30T12:00:00+01:00",
      fetchedAt: "2026-12-30T12:00:00+01:00",
    },
    kinds: sorted.map((s) => s[3]),
    lat: delta(Array.from({ length: nodes }, (_, i) => 4_945_000 + i * 1000)),
    lon: delta(Array.from({ length: nodes }, () => 1_105_000)),
    lights: delta(lights),
    from: delta(sorted.map((s) => s[0])),
    to: sorted.map((s) => s[1] - s[0]),
    meters: sorted.map((s) => s[2]),
    kind: sorted.map((_, i) => i),
    signals: sorted.map((s) => s[4] ?? 0),
  };
}
const at = (i: number): GeoPoint => ({ lat: (4945 + i) / 100, lon: 11.05 });

/** Minuten je [Zeile][Spalte] */
function minutes(s: Streets, rows: number[], places: number[]): number[][] {
  const { file } = buildDriveTable(s, { id: "abcd1234", rows: rows.map(at), places: places.map(at) });
  const bytes = Uint8Array.from(atob(file.minutes), (c) => c.charCodeAt(0));
  return rows.map((_, r) => places.map((_, c) => bytes[r * places.length + c] ?? -1));
}

const STREET: Kind = ["primary", 50, false];
const ONEWAY: Kind = ["primary", 50, true];

describe("buildDriveTable (Plan 0096, E3/E4)", () => {
  it("rechnet 0,65 × Limit: 6 500 m bei 50 km/h sind 12 Min.", () => {
    // 50 × 0,65 = 32,5 km/h; 6,5 km ÷ 32,5 km/h = 0,2 h
    expect(minutes(streets(2, [[0, 1, 6500, STREET]]), [0, 1], [0, 1])).toEqual([
      [0, 12],
      [12, 0],
    ]);
  });

  it("Ampeln kosten 15 s, unterwegs und am Ende des Abschnitts, nicht am Anfang", () => {
    // hin: 12:00 + 0:15 unterwegs + 0:15 am Ende = 12:30, aufgerundet 13; zurück 12:15
    expect(minutes(streets(2, [[0, 1, 6500, STREET, 1]], [1]), [0, 1], [0, 1])).toEqual([
      [0, 13],
      [12, 0],
    ]);
  });

  it("Autobahn mit 0,75, ohne Tempolimit der Wert der Straßenart", () => {
    const motorway: Kind = ["motorway", 80, false];
    // 80 × 0,75 = 60 km/h
    expect(
      minutes(
        streets(3, [
          [0, 1, 10_000, motorway],
          [0, 2, 1, STREET],
          [1, 2, 60_000, STREET],
        ]),
        [0],
        [1],
      ),
    ).toEqual([[10]]);
    const plain: Kind = ["residential", null, false];
    // Wohnstraße 30 × 0,65 = 19,5 km/h
    expect(minutes(streets(2, [[0, 1, 3250, plain]]), [0], [1])).toEqual([[10]]);
  });

  it("fährt in Einbahnstraßen nur in ihrer Richtung", () => {
    const ring = streets(3, [
      [0, 1, 5417, ONEWAY],
      [1, 2, 5417, ONEWAY],
      [2, 0, 5417, ONEWAY],
    ]);
    // 5 417 m = 10 Min. je Abschnitt
    expect(minutes(ring, [0, 1], [0, 1])).toEqual([
      [0, 10],
      [20, 0],
    ]);
  });

  it("rastet nie auf einer Insel, einer Sackgasse in Einbahnrichtung oder der Autobahn ein (E4)", () => {
    const motorway: Kind = ["motorway", 100, false];
    const s = streets(7, [
      [0, 1, 6500, STREET],
      // Knoten 2 berührt nur die Autobahn
      [1, 2, 1000, motorway],
      [2, 3, 1000, motorway],
      [3, 0, 6500, STREET],
      // Knoten 4: hinein, aber nicht heraus
      [3, 4, 1000, ONEWAY],
      // Knoten 5 und 6: Insel
      [5, 6, 1000, STREET],
    ]);
    // Zeile 6 rastet auf Knoten 3 ein, dem nördlichsten brauchbaren
    const [row] = minutes(s, [6], [3]);
    expect(row).toEqual([0]);
    const { stats } = buildDriveTable(s, { id: "x", rows: [at(0)], places: [at(0), at(6)] });
    expect(stats.far).toEqual([{ place: "49.51,11.05", meters: 3336 }]);
  });

  it("über 120 Min. ist keine Angabe", () => {
    expect(minutes(streets(2, [[0, 1, 65_000, STREET]]), [0], [1])).toEqual([[120]]);
    expect(minutes(streets(2, [[0, 1, 65_300, STREET]]), [0], [1])).toEqual([[NO_MINUTES]]);
  });

  // Fixture tests/fixtures/oepnv/strassen.json, 50 km/h, also 542 m je Minute; mit diesen Zellen rechnet e2e/auto.spec.ts
  it("Fixture-Zellen ab den Halten 9001, 9002 und 9003", () => {
    const fixture = streetsSchema("vgn").parse(
      JSON.parse(readFileSync(new URL("../../tests/fixtures/oepnv/strassen.json", import.meta.url), "utf8")),
    );
    const rows = [
      { lat: 49.4485, lon: 11.059 },
      { lat: 49.4497, lon: 11.064 },
      { lat: 49.4518, lon: 11.076 },
    ];
    // Theater, Beispielhof, Bibliothek, Musikschule (Ampel unterwegs), Gemeinde
    const columns = [
      { lat: 49.4495, lon: 11.0601 },
      { lat: 49.4521, lon: 11.0767 },
      { lat: 49.4498, lon: 11.0812 },
      { lat: 49.4362, lon: 11.0851 },
      { lat: 49.4301, lon: 11.0892 },
    ];
    const { file, stats } = buildDriveTable(fixture, { id: "abcd1234", rows, places: columns });
    expect(stats.far).toEqual([]);
    const bytes = Array.from(atob(file.minutes), (c) => c.charCodeAt(0));
    // 325 m = 0,6 → 1; 325 + 542 + 1 083 + 108 m = 3,8 → 4; bis 9004 4,6 und 324 m weiter 5,2 → 5; dann 135 + 1 625 m,
    // 15 s Ampel und 54 m: 8,7 → 9; zur Gemeinde 1 137 statt 54 m: 10,7 → 11
    expect(bytes.slice(0, 5)).toEqual([1, 4, 5, 9, 11]);
    expect(bytes.slice(5, 10)).toEqual([1, 2, 4, 7, 9]);
    expect(bytes.slice(10)).toEqual([3, 0, 2, 5, 7]);
  });

  it("trägt die Kennung der Wegzeit-Tabelle und die Quelle", () => {
    const { file } = buildDriveTable(streets(2, [[0, 1, 100, STREET]]), {
      id: "abcd1234",
      rows: [at(0)],
      places: [at(1)],
    });
    expect(file).toMatchObject({ version: 1, table: "abcd1234", source: { attribution: "Test" } });
    expect(file.source).not.toHaveProperty("fetchedAt");
  });
});

it("reachableShare: Anteil der größten zusammenhängenden Komponente (E2)", () => {
  expect(
    reachableShare(
      streets(4, [
        [0, 1, 100, STREET],
        [1, 2, 100, STREET],
        [2, 3, 100, ONEWAY],
      ]),
    ),
  ).toBe(0.75);
});

describe("driveGates (E4/E5)", () => {
  const input = { network: "vrr" as const, far: [], gzipMinutes: 60, cells: 100, empty: 5 };
  it("meldet nichts im Rahmen", () => {
    expect(driveGates(input)).toEqual({ errors: [], warnings: [] });
  });
  it("ein Ort weit weg von jeder Straße warnt nur, er hält keinen Datenstand an", () => {
    const { errors, warnings } = driveGates({ ...input, far: [{ place: "51.2,6.7", meters: 800 }] });
    expect(errors).toEqual([]);
    expect(warnings.join()).toMatch(/vrr.*51\.2,6\.7.*800 m/);
  });
  it("zu viele Byte je Zelle sind ein Fehler", () => {
    expect(driveGates({ ...input, gzipMinutes: 78 }).errors).toEqual([]);
    expect(driveGates({ ...input, gzipMinutes: 79 }).errors.join()).toMatch(/0,79 Byte je Zelle, erlaubt 0,78/);
    expect(driveGates({ ...input, gzipMinutes: 0, cells: 0, empty: 0 }).errors).toEqual([]);
  });
  it("zu viele Zellen ohne Zeit sind ein Fehler: Der Auszug taugt nicht", () => {
    expect(driveGates({ ...input, empty: 6 }).errors.join()).toMatch(/vrr: 6 % der Zellen ohne Zeit, erlaubt 5 %/);
  });
});
