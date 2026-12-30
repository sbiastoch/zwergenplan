/**
 * Stadtgrenzen und Gewässer für die Karte auf „Zwergenplan in Zahlen“ (Plan 0093, E1): schreibt
 * `scripts/lib/city-shapes.json`, fertige SVG-Pfade je Region. Von Hand nach einer neuen Region:
 *   node scripts/city-shapes.ts
 *
 * Nur von Hand: Der Build und die Seite laden nichts nach (ADR 0059, Nachtrag); hier läuft es einmal, mit einer Anfrage je Sekunde an Nominatim.
 * Hinter einem Proxy: `NODE_USE_ENV_PROXY=1` davor.
 *
 * Quellen: Grenze von Nominatim (© OpenStreetMap-Mitwirkende, ODbL), Gewässer aus den Vektorkacheln von OpenFreeMap
 * (© OpenMapTiles, © OpenStreetMap-Mitwirkende). Die Rechteinhaber und OpenFreeMap nennt die Fußzeile der Seite.
 */
import { writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import { REGION_IDS, type RegionId } from "../src/domain/regions.ts";
import type { CityShape } from "../src/zahlen/types.ts";
import { area, frameOf, inside, type Point, simplify, svgPath } from "./lib/city-shapes.ts";

/** OSM-Relation der Stadt; `rivers`: Flüsse, die erst als Linie zu sehen sind (breite kommen als Fläche) */
const CITIES: Record<RegionId, { relation: number; rivers: readonly string[] }> = {
  fuerth: { relation: 62374, rivers: ["Pegnitz", "Rednitz", "Regnitz"] },
  nuernberg: { relation: 62780, rivers: ["Pegnitz", "Rednitz"] },
  duesseldorf: { relation: 62539, rivers: [] },
  oldenburg: { relation: 62409, rivers: ["Hunte", "Haaren"] },
  potsdam: { relation: 62369, rivers: [] },
};
const OUT = "scripts/lib/city-shapes.json";
const TILES = "https://tiles.openfreemap.org/planet";
const ZOOM = 11;
const SIDE = 2 ** ZOOM;
/** kleinere Gewässer und Inseln sieht man nicht; Fläche in Einheiten der viewBox */
const MIN_AREA = 8;
/** gepackt gut 1,5 kB je Stadt; die Seite trägt alle Formen (Plan 0093) */
const MAX_CHARS = 7000;

/** Nominatim setzt gelegentlich aus: bis zu drei Versuche, dazwischen fünf Sekunden */
async function get(url: string, tries = 3): Promise<Response> {
  try {
    const res = await fetch(url, { headers: { "User-Agent": "city-shapes" }, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`${res.status} ${url}`);
    return res;
  } catch (error) {
    if (tries <= 1) throw error;
    await sleep(5000);
    return get(url, tries - 1);
  }
}

/** Das größte Teilgebiet: Nürnbergs Exklaven im Osten machten die Karte um ein Drittel kleiner */
async function outlineOf(relation: number): Promise<Point[]> {
  const url = `https://nominatim.openstreetmap.org/lookup?osm_ids=R${relation}&format=json&polygon_geojson=1`;
  // Cast begründet: Antwortformat von Nominatim, `coordinates` prüft der Fehler darunter
  const [place] = (await (await get(url)).json()) as {
    geojson: { type: string; coordinates: Point[][] | Point[][][] };
  }[];
  const parts = place?.geojson.type === "MultiPolygon" ? place.geojson.coordinates : [place?.geojson.coordinates];
  const [largest] = (parts as Point[][][]).map((p) => p[0] ?? []).sort((a, b) => area(b) - area(a));
  if (!largest || largest.length < 4) throw new Error(`Relation ${relation}: keine Fläche`);
  return largest;
}

async function shapeOf(region: RegionId, template: string): Promise<CityShape> {
  const { relation, rivers } = CITIES[region];
  const outline = await outlineOf(relation);
  const { project, ...frame } = frameOf(outline);
  const border = outline.map(project);
  const visible = (line: readonly Point[]) => line.some((p) => inside(p, border));
  const [west, east] = [Math.min(...outline.map((p) => p[0])), Math.max(...outline.map((p) => p[0]))];
  const [south, north] = [Math.min(...outline.map((p) => p[1])), Math.max(...outline.map((p) => p[1]))];

  const column = (lon: number) => Math.floor(((lon + 180) / 360) * SIDE);
  const row = (lat: number) => Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * SIDE);
  const water: string[] = [];
  const lines: string[] = [];
  const found = new Set<string>();
  for (let tx = column(west); tx <= column(east); tx++)
    for (let ty = row(north); ty <= row(south); ty++) {
      const url = template.replace("{z}", `${ZOOM}`).replace("{x}", `${tx}`).replace("{y}", `${ty}`);
      const { layers } = new VectorTile(new PbfReader(new Uint8Array(await (await get(url)).arrayBuffer())));
      const features = (name: string) =>
        Array.from({ length: layers[name]?.length ?? 0 }, (_, i) => layers[name]?.feature(i).toGeoJSON(tx, ty, ZOOM));
      for (const f of features("water")) {
        const g = f?.geometry;
        const parts = g?.type === "Polygon" ? [g.coordinates] : g?.type === "MultiPolygon" ? g.coordinates : [];
        for (const rings of parts as Point[][][]) {
          const [shore, ...islands] = rings.map((ring) => ring.map(project));
          if (!shore || area(shore) < MIN_AREA || !visible(shore)) continue;
          // Inseln laufen andersherum (Vektorkachel-Spezifikation), in einem Pfad bleiben sie so Land
          for (const ring of [shore, ...islands.filter((i) => area(i) >= MIN_AREA)])
            water.push(svgPath(simplify(ring), true));
        }
      }
      for (const f of features("waterway")) {
        const g = f?.geometry;
        const name = String(f?.properties?.["name"]);
        if (!rivers.includes(name)) continue;
        const parts = g?.type === "LineString" ? [g.coordinates] : g?.type === "MultiLineString" ? g.coordinates : [];
        for (const line of parts as Point[][]) {
          const points = line.map(project);
          if (!visible(points)) continue;
          lines.push(svgPath(simplify(points), false));
          found.add(name);
        }
      }
    }
  const missing = rivers.filter((r) => !found.has(r));
  if (missing.length > 0) throw new Error(`${region}: nicht in den Kacheln: ${missing.join(", ")}`);
  const shape = { ...frame, outline: svgPath(simplify(border), true), water: water.join(""), rivers: lines.join("") };
  const size = JSON.stringify(shape).length;
  if (size > MAX_CHARS) throw new Error(`${region}: ${size} Zeichen, erlaubt ${MAX_CHARS}`);
  console.log(`✓ ${region}: ${size} Zeichen`);
  return shape;
}

// Cast begründet: TileJSON von OpenFreeMap; fehlt die Adresse, wirft die nächste Zeile
const [template] = ((await (await get(TILES)).json()) as { tiles: string[] }).tiles;
if (!template) throw new Error("OpenFreeMap: keine Kachel-Adresse");
const shapes: Partial<Record<RegionId, CityShape>> = {};
for (const region of REGION_IDS) {
  shapes[region] = await shapeOf(region, template);
  await sleep(1000);
}
writeFileSync(OUT, `${JSON.stringify(shapes, null, 2)}\n`);
