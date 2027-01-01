/**
 * Fahrzeit mit dem Auto (Plan 0096, E3–E5; ADR 0061): aus dem Straßenauszug eines Netzes entsteht `auto.json` mit den
 * Zeilen und Spalten der Wegzeit-Tabelle. Je Ort läuft ein Dijkstra rückwärts, also vom Ort zu allen Kreuzungen.
 *
 * Rein: keine Dateien, kein Netz (dependency-cruiser `transit-build-pure`).
 */
import { type GeoPoint, haversineMeters } from "../../src/domain/geo.ts";
import { placeKey } from "../../src/domain/place-key.ts";
import type { NetworkId } from "../../src/domain/regions.ts";
import type { RoadClass, Streets } from "../../src/domain/schema.ts";
import { MAX_MINUTES, NO_MINUTES, valueAt } from "../../src/domain/transit.ts";
import type { DriveTableFile } from "../../src/domain/transit-types.ts";
import { encodeBytes } from "./table.ts";

/**
 * Tempo an einem Vormittag unter der Woche: Anteil des Tempolimits und Halt je Ampel. Damit kommen in allen vier
 * Netzen 21 bis 23 Min. je 10 km heraus, TomTom misst für Nürnberg und Düsseldorf 23 bis 25 (Plan 0096, Messung).
 */
const TOWN_SHARE = 0.65;
const MOTORWAY_SHARE = 0.75;
const LIGHT_SECONDS = 15;

/** km/h, wo OSM kein Tempolimit nennt */
const DEFAULT_LIMIT: Record<RoadClass, number> = {
  motorway: 110,
  trunk: 80,
  primary: 50,
  secondary: 50,
  tertiary: 50,
  unclassified: 45,
  residential: 30,
  living_street: 8,
  motorway_link: 55,
  trunk_link: 45,
  primary_link: 40,
  secondary_link: 40,
  tertiary_link: 40,
};

const isMotorway = (road: RoadClass) => road === "motorway" || road === "motorway_link";

/** Gerichtete Kanten als verkettete Listen: `head[Knoten]` → Kante, `next[Kante]` → nächste Kante, −1 = Ende */
interface Edges {
  head: Int32Array;
  next: Int32Array;
  to: Int32Array;
  seconds: Float64Array;
}

interface RoadGraph {
  lat: Float64Array;
  lon: Float64Array;
  /** in Fahrtrichtung bzw. gegen sie */
  forward: Edges;
  backward: Edges;
  /** Knoten, die eine andere Straße als eine Autobahn berührt */
  offMotorway: Uint8Array;
}

function undelta(values: readonly number[], scale = 1): Float64Array {
  let acc = 0;
  return Float64Array.from(values, (v) => {
    acc += v;
    return acc / scale;
  });
}

function edges(nodes: number, list: ReadonlyArray<readonly [from: number, to: number, seconds: number]>): Edges {
  const head = new Int32Array(nodes).fill(-1);
  const next = new Int32Array(list.length);
  list.forEach(([from], i) => {
    next[i] = valueAt(head, from);
    head[from] = i;
  });
  return {
    head,
    next,
    to: Int32Array.from(list, ([, to]) => to),
    seconds: Float64Array.from(list, ([, , seconds]) => seconds),
  };
}

function roadGraph(streets: Streets): RoadGraph {
  const nodes = streets.lat.length;
  const light = new Uint8Array(nodes);
  for (const i of undelta(streets.lights)) light[i] = 1;
  const offMotorway = new Uint8Array(nodes);
  const from = undelta(streets.from);
  const list: Array<readonly [number, number, number]> = [];
  streets.to.forEach((offset, i) => {
    const a = valueAt(from, i);
    const b = a + offset;
    const kind = streets.kinds[valueAt(streets.kind, i)];
    if (!kind) return;
    const [road, limit, oneway] = kind;
    if (!isMotorway(road)) offMotorway[a] = offMotorway[b] = 1;
    const kmh = (limit ?? DEFAULT_LIMIT[road]) * (isMotorway(road) ? MOTORWAY_SHARE : TOWN_SHARE);
    const seconds = valueAt(streets.meters, i) / (kmh / 3.6) + valueAt(streets.signals, i) * LIGHT_SECONDS;
    // die Ampel am Ende des Abschnitts zählt, die am Anfang hat schon der vorige
    list.push([a, b, seconds + valueAt(light, b) * LIGHT_SECONDS]);
    if (!oneway) list.push([b, a, seconds + valueAt(light, a) * LIGHT_SECONDS]);
  });
  return {
    lat: undelta(streets.lat, 1e5),
    lon: undelta(streets.lon, 1e5),
    forward: edges(nodes, list),
    backward: edges(
      nodes,
      list.map(([a, b, seconds]) => [b, a, seconds] as const),
    ),
    offMotorway,
  };
}

/**
 * Größte stark zusammenhängende Komponente (Kosaraju, ohne Rekursion): Von jedem ihrer Knoten kommt man zu jedem
 * anderen und zurück. Nur dort rasten Halte und Orte ein, dann hat jede Zelle eine Fahrzeit (E4).
 */
function largestComponent({ forward, backward }: RoadGraph): { member: Uint8Array; size: number } {
  const nodes = forward.head.length;
  const seen = new Uint8Array(nodes);
  /** Knoten in der Reihenfolge, in der die Tiefensuche sie verlässt */
  const left: number[] = [];
  const edgeAt = Int32Array.from(forward.head);
  for (let root = 0; root < nodes; root++) {
    if (seen[root]) continue;
    seen[root] = 1;
    const stack = [root];
    for (let node = stack.at(-1); node !== undefined; node = stack.at(-1)) {
      const e = valueAt(edgeAt, node);
      if (e === -1) {
        left.push(node);
        stack.pop();
        continue;
      }
      edgeAt[node] = valueAt(forward.next, e);
      const to = valueAt(forward.to, e);
      if (seen[to]) continue;
      seen[to] = 1;
      stack.push(to);
    }
  }
  const group = new Int32Array(nodes).fill(-1);
  let best = { id: -1, size: 0 };
  for (const root of left.reverse()) {
    if (valueAt(group, root) !== -1) continue;
    group[root] = root;
    const stack = [root];
    let size = 0;
    for (let node = stack.pop(); node !== undefined; node = stack.pop()) {
      size++;
      for (let e = valueAt(backward.head, node); e !== -1; e = valueAt(backward.next, e)) {
        const to = valueAt(backward.to, e);
        if (valueAt(group, to) !== -1) continue;
        group[to] = root;
        stack.push(to);
      }
    }
    if (size > best.size) best = { id: root, size };
  }
  return { member: Uint8Array.from(group, (g) => (g === best.id ? 1 : 0)), size: best.size };
}

/** Anteil der Kreuzungen in der größten Komponente; wenig heißt, dass dem Auszug Straßen fehlen (E2) */
export const reachableShare = (streets: Streets): number =>
  largestComponent(roadGraph(streets)).size / streets.lat.length;

/** Kürzeste Fahrzeit in Sekunden von `start` zu allen Knoten entlang `graph` (Dijkstra mit binärem Heap) */
function shortest({ head, next, to, seconds }: Edges, start: number): Float64Array {
  const best = new Float64Array(head.length).fill(Number.POSITIVE_INFINITY);
  const costs: number[] = [];
  const nodes: number[] = [];
  const push = (cost: number, node: number) => {
    let i = costs.length;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (valueAt(costs, parent) <= cost) break;
      costs[i] = valueAt(costs, parent);
      nodes[i] = valueAt(nodes, parent);
      i = parent;
    }
    costs[i] = cost;
    nodes[i] = node;
  };
  const pop = (): [cost: number, node: number] | undefined => {
    const lastCost = costs.pop();
    const lastNode = nodes.pop();
    if (lastCost === undefined || lastNode === undefined) return undefined;
    if (costs.length === 0) return [lastCost, lastNode];
    const top: [number, number] = [valueAt(costs, 0), valueAt(nodes, 0)];
    let i = 0;
    for (let child = 1; child < costs.length; child = 2 * i + 1) {
      if (child + 1 < costs.length && valueAt(costs, child + 1) < valueAt(costs, child)) child++;
      if (valueAt(costs, child) >= lastCost) break;
      costs[i] = valueAt(costs, child);
      nodes[i] = valueAt(nodes, child);
      i = child;
    }
    costs[i] = lastCost;
    nodes[i] = lastNode;
    return top;
  };
  best[start] = 0;
  push(0, start);
  for (let top = pop(); top !== undefined; top = pop()) {
    const [cost, node] = top;
    if (cost > valueAt(best, node)) continue;
    for (let e = valueAt(head, node); e !== -1; e = valueAt(next, e)) {
      const target = valueAt(to, e);
      const total = cost + valueAt(seconds, e);
      if (total >= valueAt(best, target)) continue;
      best[target] = total;
      push(total, target);
    }
  }
  return best;
}

/** Nächster erlaubter Knoten. Verglichen wird in der Ebene, das ist auf Stadtgröße genau genug und viel schneller. */
function snapper(graph: RoadGraph, allowed: Uint8Array): (p: GeoPoint) => number {
  const nodes: number[] = [];
  allowed.forEach((ok, i) => {
    if (ok) nodes.push(i);
  });
  return ({ lat, lon }) => {
    const shrink = Math.cos((lat * Math.PI) / 180);
    let best = -1;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const i of nodes) {
      const y = valueAt(graph.lat, i) - lat;
      const x = (valueAt(graph.lon, i) - lon) * shrink;
      const distance = x * x + y * y;
      if (distance < bestDistance) {
        best = i;
        bestDistance = distance;
      }
    }
    if (best === -1) throw new Error("Straßenauszug ohne brauchbare Kreuzung");
    return best;
  };
}

/** Ein Ort so weit weg von der nächsten Kreuzung ist wohl falsch verortet oder dem Auszug fehlt eine Straße (E4) */
const FAR_METERS = 500;

/** `placeKey` und Abstand zur nächsten Kreuzung */
interface FarPlace {
  place: string;
  meters: number;
}

/** Rechnet `auto.json`. `rows` und `places` sind Zeilen und Spalten der Wegzeit-Tabelle mit der Kennung `id`. */
export function buildDriveTable(
  streets: Streets,
  table: { id: string; rows: readonly GeoPoint[]; places: readonly GeoPoint[] },
): { file: DriveTableFile; stats: { far: FarPlace[]; empty: number } } {
  const graph = roadGraph(streets);
  const { member } = largestComponent(graph);
  const snap = snapper(
    graph,
    member.map((m, i) => m & valueAt(graph.offMotorway, i)),
  );
  const { rows, places } = table;
  const rowNodes = rows.map(snap);
  const bytes = new Uint8Array(rows.length * places.length);
  const far: FarPlace[] = [];
  let empty = 0;
  places.forEach((place, col) => {
    const node = snap(place);
    const meters = haversineMeters(place, { lat: valueAt(graph.lat, node), lon: valueAt(graph.lon, node) });
    if (meters > FAR_METERS) far.push({ place: placeKey(place), meters: Math.round(meters) });
    const seconds = shortest(graph.backward, node);
    rowNodes.forEach((from, row) => {
      const minutes = Math.round(valueAt(seconds, from) / 60);
      if (minutes > MAX_MINUTES) empty++;
      bytes[row * places.length + col] = minutes <= MAX_MINUTES ? minutes : NO_MINUTES;
    });
  });
  const { attribution, title, url, license, licenseUrl, modified } = streets.source;
  return {
    file: {
      version: 1,
      table: table.id,
      source: { attribution, title, url, license, licenseUrl, modified },
      minutes: encodeBytes(bytes),
    },
    stats: { far, empty },
  };
}

/**
 * Obergrenze je Zelle wie `maxBytesPerCell`, für die rohen Bytes gepackt: gemessen 0,58 bis 0,63 Byte in allen Netzen
 * (2027-01-01), plus rund 25 %. Bis Plan 0107 galt 0,82 für den Base64-Text, und `vrr` lag mit 0,817 knapp darunter.
 */
const MAX_BYTES_PER_CELL = 0.78;

/**
 * So viele Zellen dürfen ohne Zeit sein. Innerhalb eines Netzes ist jeder Ort in 2 Std. erreichbar (gemessen 0 % in allen
 * Netzen); mehr heißt, der Auszug taugt nicht. Der Datenweg fährt keine Fixture-Suite, das Gate steht deshalb im Build.
 */
const MAX_EMPTY_SHARE = 0.05;

/** Gates der Autozeit eines Netzes. Ein Ort abseits der Straßen warnt nur: Der Nachtlauf legt Orte selbst an (E4). */
export function driveGates(input: {
  network: NetworkId;
  far: readonly FarPlace[];
  gzipMinutes: number;
  cells: number;
  /** Zellen ohne Zeit */
  empty: number;
}): {
  errors: string[];
  warnings: string[];
} {
  const { network, far, gzipMinutes, cells, empty } = input;
  const fmt = (v: number) => v.toLocaleString("de-DE", { maximumFractionDigits: 2 });
  const perCell = cells === 0 ? 0 : gzipMinutes / cells;
  const errors: string[] = [];
  if (perCell > MAX_BYTES_PER_CELL)
    errors.push(`Autozeit ${network}: ${fmt(perCell)} Byte je Zelle, erlaubt ${fmt(MAX_BYTES_PER_CELL)} (Plan 0107)`);
  if (empty > cells * MAX_EMPTY_SHARE)
    errors.push(
      `Autozeit ${network}: ${fmt((100 * empty) / cells)} % der Zellen ohne Zeit, erlaubt ${MAX_EMPTY_SHARE * 100} %`,
    );
  return {
    errors,
    warnings: far.map(
      ({ place, meters }) => `Autozeit ${network}: Ort ${place} liegt ${fmt(meters)} m von der nächsten Kreuzung`,
    ),
  };
}
