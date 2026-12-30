/**
 * Reine Teile von `scripts/city-shapes.ts` (Plan 0093, E1): Ausschnitt der Karte, Vereinfachung und SVG-Pfad.
 */
import { type CityShape, MAP } from "../../src/zahlen/types.ts";

/** Länge und Breite, nach `project` x und y in der viewBox */
export type Point = [number, number];

/** In Einheiten der viewBox, auf dem Telefon etwa ein Pixel */
const TOLERANCE = 0.8;

export const area = (ring: readonly Point[]) =>
  Math.abs(
    ring.reduce((sum, [x, y], i) => {
      const [u, v] = ring[(i + 1) % ring.length] ?? [x, y];
      return sum + x * v - u * y;
    }, 0) / 2,
  );

export const inside = ([x, y]: Point, ring: readonly Point[]) =>
  ring.reduce((odd, [ax, ay], i) => {
    const [bx, by] = ring.at(i - 1) ?? [ax, ay];
    return ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !odd : odd;
  }, false);

/** Größter Ausschnitt, in den die Stadt passt, waagerecht mittig, Norden oben */
export function frameOf(outline: readonly Point[]): Pick<CityShape, "west" | "north" | "x" | "y" | "height"> & {
  project: (p: Point) => Point;
} {
  const [lons, lats] = [outline.map((p) => p[0]), outline.map((p) => p[1])];
  const [w, e, s, n] = [Math.min(...lons), Math.max(...lons), Math.min(...lats), Math.max(...lats)];
  const squeeze = Math.cos((((n + s) / 2) * Math.PI) / 180);
  const y = Math.min((MAP.width - 2 * MAP.pad) / ((e - w) * squeeze), (MAP.maxHeight - 2 * MAP.pad) / (n - s));
  const x = y * squeeze;
  const short = (v: number) => Number(v.toFixed(4));
  const west = short((e + w) / 2 - MAP.width / x / 2);
  const north = short(n + MAP.pad / y);
  return {
    west,
    north,
    x: short(x),
    y: short(y),
    height: Math.round((n - s) * y + 2 * MAP.pad),
    project: ([lon, lat]) => [(lon - west) * x, (north - lat) * y],
  };
}

/** Douglas-Peucker */
export function simplify(line: readonly Point[]): Point[] {
  const [a, b] = [line[0], line.at(-1)];
  if (!a || !b || line.length < 3) return [...line];
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const length = Math.hypot(dx, dy);
  const off = ([x, y]: Point) =>
    length > 0 ? Math.abs(dy * (x - a[0]) - dx * (y - a[1])) / length : Math.hypot(x - a[0], y - a[1]);
  const far = line.reduce((best, p, i) => (off(p) > off(line[best] ?? a) ? i : best), 0);
  if (off(line[far] ?? a) <= TOLERANCE) return [a, b];
  return [...simplify(line.slice(0, far + 1)).slice(0, -1), ...simplify(line.slice(far))];
}

/** Relative Schritte in halben Einheiten, höchstens halb so lang wie feste Koordinaten; Pfade lassen sich aneinanderhängen */
export function svgPath(line: readonly Point[], closed: boolean): string {
  const halves = line.map(([x, y]): Point => [Math.round(2 * x), Math.round(2 * y)]);
  const steps = halves.map(([x, y], i): Point => [x - (halves[i - 1]?.[0] ?? 0), y - (halves[i - 1]?.[1] ?? 0)]);
  const numbers = steps.filter(([x, y], i) => i === 0 || x !== 0 || y !== 0).flat();
  // „m“ zieht nach dem ersten Paar Linien; „.5“ statt „0.5“, Leerzeichen nur, wo kein Minus trennt
  const text = numbers.map((n) => String(n / 2).replace(/^(-?)0\./, "$1."));
  return `M0 0m${text.join(" ").replaceAll(" -", "-")}${closed ? "z" : ""}`;
}
