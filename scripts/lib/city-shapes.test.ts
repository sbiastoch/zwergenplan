import { describe, expect, it } from "vitest";
import { DISTRICTS_BY_REGION } from "../../src/domain/districts.ts";
import { PUBLIC_REGIONS, type RegionId } from "../../src/domain/regions.ts";
import { MAP } from "../../src/zahlen/types.ts";
import shapes from "./city-shapes.json" with { type: "json" };
import { area, frameOf, inside, type Point, simplify, svgPath } from "./city-shapes.ts";

/** Liest zurück, was `svgPath` schreibt: ein Ring je „M0 0m“ */
const ringsOf = (path: string): Point[][] =>
  path
    .split("M0 0m")
    .slice(1)
    .map((part) => {
      const n = [...part.matchAll(/-?(?:\d+(?:\.\d+)?|\.\d+)/g)].map((m) => Number(m[0]));
      let [x, y] = [0, 0];
      return Array.from({ length: n.length / 2 }, (_, i): Point => {
        x += n[2 * i] ?? 0;
        y += n[2 * i + 1] ?? 0;
        return [x, y];
      });
    });

describe("Pfade", () => {
  it("behält Ecken, lässt Punkte auf der Geraden weg", () => {
    expect(
      simplify([
        [0, 0],
        [5, 0.3],
        [10, 0],
        [10, 10],
      ]),
    ).toEqual([
      [0, 0],
      [10, 0],
      [10, 10],
    ]);
    const square: Point[] = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
      [0, 0],
    ];
    expect(simplify(square)).toEqual(square);
  });
  it("schreibt relative halbe Schritte, die sich zurücklesen lassen", () => {
    const line: Point[] = [
      [1, 2],
      [1.5, 1.5],
      [1.6, 1.4],
      [11, -0.5],
    ];
    expect(svgPath(line, true)).toBe("M0 0m1 2 .5-.5 9.5-2z");
    expect(
      ringsOf(
        svgPath(line, true) +
          svgPath(
            [
              [3, 3],
              [4, 4],
            ],
            false,
          ),
      ),
    ).toEqual([
      [
        [1, 2],
        [1.5, 1.5],
        [11, -0.5],
      ],
      [
        [3, 3],
        [4, 4],
      ],
    ]);
  });
  it("Ausschnitt: passt ins Bild, Norden oben", () => {
    const { project, height } = frameOf([
      [11, 49],
      [11.2, 49],
      [11.2, 49.3],
      [11, 49.3],
    ]);
    expect(height).toBe(MAP.maxHeight);
    const [[left, top], [right, bottom]] = [project([11, 49.3]), project([11.2, 49])];
    expect(top).toBeCloseTo(MAP.pad, 0);
    expect(bottom).toBeCloseTo(height - MAP.pad, 0);
    expect(left).toBeGreaterThan(0);
    expect(left).toBeCloseTo(MAP.width - right, 0);
  });
});

describe.each(Object.keys(PUBLIC_REGIONS) as RegionId[])("Karte von %s", (region) => {
  const { west, north, x, y, ...shape } = shapes[region];
  const [border = []] = ringsOf(shape.outline);
  // wie das SVG füllt (`nonzero`): Kacheln überlappen und zählen doppelt, Inseln laufen andersherum
  const turn = (ring: Point[]) =>
    Math.sign(
      ring.reduce((sum, [px, py], i) => {
        const [qx, qy] = ring[(i + 1) % ring.length] ?? [px, py];
        return sum + px * qy - qx * py;
      }, 0),
    );
  const water = ringsOf(shape.water);
  const wet = (p: Point) => water.reduce((sum, ring) => sum + (inside(p, ring) ? turn(ring) : 0), 0) !== 0;
  it("die Grenze füllt das Bild", () => {
    expect(area(border)).toBeGreaterThan(0.25 * MAP.width * shape.height);
    for (const [px, py] of border) {
      expect(px).toBeGreaterThanOrEqual(0);
      expect(px).toBeLessThanOrEqual(MAP.width);
      expect(py).toBeGreaterThanOrEqual(0);
      expect(py).toBeLessThanOrEqual(shape.height);
    }
  });
  it.each(DISTRICTS_BY_REGION[region].map((d) => [d.name, d.point] as const))(
    "%s liegt in der Stadt, an Land",
    (_, d) => {
      const p: Point = [(d.lon - west) * x, (north - d.lat) * y];
      expect(inside(p, border)).toBe(true);
      expect(wet(p)).toBe(false);
    },
  );
});
