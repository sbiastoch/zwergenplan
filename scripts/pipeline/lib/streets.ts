/**
 * Straßenauszug eines Netzes aus einer Overpass-Antwort (Plan 0096, E1/E2; ADR 0061). Rein: Abfrage, Zuschnitt,
 * Prüfung und Text; Netz und Dateien liegen in io/streets.ts.
 *
 * Aus den Wegen werden Abschnitte zwischen Kreuzungen, denn nur dort kann man abbiegen. Nicht beachtet sind
 * Abbiegeverbote, Schranken und Zufahrten „nur Anlieger“: Für „ca. 20 Min.“ genügt es.
 */
import { z } from "zod";
import { type BBox, haversineMeters } from "../../../src/domain/geo.ts";
import type { NetworkId } from "../../../src/domain/regions.ts";
import { ROAD_CLASSES, type RoadClass, type Streets, streetsSchema } from "../../../src/domain/schema.ts";
import { toBerlinIso } from "../../../src/domain/time.ts";

/** Alle Straßen mit Autoverkehr in der bbox samt ihren Punkten; private und gesperrte nicht */
export function overpassQuery({ minLat, minLon, maxLat, maxLon }: BBox): string {
  return [
    "[out:json][timeout:170];",
    `way["highway"~"^(${ROAD_CLASSES.join("|")})$"]["access"!~"^(private|no)$"]["motor_vehicle"!~"^(private|no)$"]`,
    `(${minLat},${minLon},${maxLat},${maxLon});`,
    "(._;>;);out body qt;",
  ].join("\n");
}

const Tags = z.record(z.string(), z.string());
const OsmNode = z.object({
  type: z.literal("node"),
  id: z.number(),
  lat: z.number(),
  lon: z.number(),
  tags: Tags.optional(),
});
const OsmWay = z.object({ type: z.literal("way"), id: z.number(), nodes: z.array(z.number()), tags: Tags });
const Answer = z.object({
  osm3s: z.object({ timestamp_osm_base: z.string() }),
  /** steht nur bei Fehlern: Zeitlimit oder Speicher; die Elemente davor sind trotzdem da, nur nicht alle */
  remark: z.string().optional(),
  elements: z.array(z.discriminatedUnion("type", [OsmNode, OsmWay])),
});

const SOURCE = {
  attribution: "© OpenStreetMap-Mitwirkende",
  title: "Straßen aus OpenStreetMap",
  url: "https://www.openstreetmap.org/copyright",
  license: "ODbL 1.0",
  licenseUrl: "https://opendatacommons.org/licenses/odbl/1-0/",
};

const isRoadClass = (value: string | undefined): value is RoadClass => ROAD_CLASSES.some((c) => c === value);

/** `maxspeed` in km/h; `null`, wo keine Zahl steht, dann gilt im Build der Wert der Straßenart */
function speedLimit(maxspeed: string | undefined): number | null {
  if (maxspeed === "walk") return 7;
  if (maxspeed === "none") return 130;
  const value = Number.parseInt(maxspeed ?? "", 10);
  return value > 0 && value <= 130 ? value : null;
}

/** 1 = in Richtung der Punkte, −1 = dagegen, 0 = beide. Autobahn und Kreisverkehr sind es auch ohne Angabe. */
function onewayOf(road: RoadClass, tags: z.infer<typeof Tags>): 1 | -1 | 0 {
  const { oneway, junction } = tags;
  if (oneway === "-1") return -1;
  if (oneway === "yes" || oneway === "1" || oneway === "true") return 1;
  if (oneway === "no") return 0;
  const implied =
    road === "motorway" || road === "motorway_link" || junction === "roundabout" || junction === "circular";
  return implied ? 1 : 0;
}

interface Segment {
  from: number;
  to: number;
  meters: number;
  kind: string;
  signals: number;
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/** ab dem zweiten Wert die Differenz zum vorigen */
const delta = (values: readonly number[]) => values.map((v, i) => v - (values[i - 1] ?? 0));

/** Baut den Auszug und prüft ihn. Wirft bei einer unvollständigen Antwort (E2). */
/** Der Server hat mittendrin aufgehört (Zeitlimit, Speicher): ein neuer Versuch kann gelingen */
export class OverpassAborted extends Error {}

export function extractStreets(raw: unknown, network: NetworkId, fetchedAt: string): Streets {
  const answer = Answer.parse(raw);
  if (answer.remark) throw new OverpassAborted(`Overpass hat abgebrochen: ${answer.remark}`);
  const points = new Map<number, z.infer<typeof OsmNode>>();
  const ways: Array<{ nodes: number[]; road: RoadClass; tags: z.infer<typeof Tags> }> = [];
  for (const e of answer.elements) if (e.type === "node") points.set(e.id, e);
  for (const e of answer.elements) {
    if (e.type !== "way") continue;
    const road = e.tags["highway"];
    if (!isRoadClass(road) || e.nodes.length < 2 || !e.nodes.every((n) => points.has(n))) continue;
    ways.push({ nodes: e.nodes, road, tags: e.tags });
  }

  // Kreuzung ist, wo sich Wege berühren oder ein Weg endet
  const uses = new Map<number, number>();
  for (const { nodes } of ways) {
    nodes.forEach((n, i) => {
      uses.set(n, (uses.get(n) ?? 0) + (i === 0 || i === nodes.length - 1 ? 2 : 1));
    });
  }
  const hasLight = (id: number) => points.get(id)?.tags?.["highway"] === "traffic_signals";

  const segments: Segment[] = [];
  for (const { nodes, road, tags } of ways) {
    const oneway = onewayOf(road, tags);
    const kind = JSON.stringify([road, speedLimit(tags["maxspeed"]), oneway !== 0]);
    const line = oneway === -1 ? nodes.toReversed() : nodes;
    let start = line[0] ?? 0;
    let meters = 0;
    let signals = 0;
    line.forEach((id, i) => {
      const a = points.get(line[i - 1] ?? -1);
      const b = points.get(id);
      if (!a || !b) return;
      meters += haversineMeters(a, b);
      if ((uses.get(id) ?? 0) < 2) {
        if (hasLight(id)) signals++;
        return;
      }
      if (start !== id) segments.push({ from: start, to: id, meters: Math.max(1, Math.round(meters)), kind, signals });
      start = id;
      meters = 0;
      signals = 0;
    });
  }
  if (segments.length === 0) throw new Error("keine Straßen in der Antwort");

  // Feste Reihenfolge, damit ein neuer Auszug nur zeigt, was sich geändert hat, und gut packt
  const nodes = [...new Set(segments.flatMap((s) => [s.from, s.to]))]
    .map((id) => {
      const p = points.get(id);
      return { id, lat: Math.round((p?.lat ?? 0) * 1e5), lon: Math.round((p?.lon ?? 0) * 1e5) };
    })
    .sort((a, b) => a.lat - b.lat || a.lon - b.lon || a.id - b.id);
  const index = new Map(nodes.map((n, i) => [n.id, i]));
  const kinds = [...new Set(segments.map((s) => s.kind))].sort(cmp);
  const kindIndex = new Map(kinds.map((k, i) => [k, i]));
  const rows = segments
    .map((s) => ({
      from: index.get(s.from) ?? 0,
      to: index.get(s.to) ?? 0,
      meters: s.meters,
      kind: kindIndex.get(s.kind) ?? 0,
      signals: s.signals,
    }))
    .sort((a, b) => a.from - b.from || a.to - b.to || a.meters - b.meters || a.kind - b.kind);

  return streetsSchema(network).parse({
    source: { ...SOURCE, modified: toBerlinIso(new Date(answer.osm3s.timestamp_osm_base)), fetchedAt },
    kinds: kinds.map((k): unknown => JSON.parse(k)),
    lat: delta(nodes.map((n) => n.lat)),
    lon: delta(nodes.map((n) => n.lon)),
    lights: delta(nodes.flatMap((n, i) => (hasLight(n.id) ? [i] : []))),
    from: delta(rows.map((r) => r.from)),
    to: rows.map((r) => r.to - r.from),
    meters: rows.map((r) => r.meters),
    kind: rows.map((r) => r.kind),
    signals: rows.map((r) => r.signals),
  });
}

/** So viel vom alten Auszug muss ein neuer mindestens haben, sonst fehlt ihm wohl ein Teil (E2) */
const MIN_SEGMENT_SHARE = 0.7;
export const isPatchy = (next: Pick<Streets, "from">, current: Pick<Streets, "from">): boolean =>
  next.from.length < current.from.length * MIN_SEGMENT_SHARE;

/** JSON mit einem Feld je Zeile */
export function serializeStreets(streets: Streets): string {
  const lines = Object.entries(streets).map(([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value)}`);
  return `{\n${lines.join(",\n")}\n}\n`;
}
