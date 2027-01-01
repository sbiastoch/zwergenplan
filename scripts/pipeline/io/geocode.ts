/**
 * Nominatim-Geocoding für neue Orte im Katalog (Plan 0050, E5), nach der Usage Policy: höchstens 4 Anfragen pro
 * Minute, Ergebnisse gecacht.
 *
 * Reihenfolge je Eingabe: Katalog des Laufs (`known`), `orte` aus dem Zustand der Region, Lauf-Cache
 * (`geocode-v3.json`), dann Nominatim in drei Stufen, jeweils erster Treffer in der bbox der Region:
 *   1. Freitext, 2. strukturiert (`street`, `city`, `postalcode`, `bounded`), 3. benannter Ort (Name und Stadt) mit
 *   erlaubten OSM-Tags. Stufe 2 und 3 nur nach einem Fehlschlag der vorigen.
 * Drei Ausgänge: Treffer, kein Treffer, Ausfall (Netz, 403/429, 5xx). Ein Ausfall wird nie gespeichert; „kein
 * Treffer“ merkt sich der Lauf und der Lauf-Cache 30 Tage, Treffer gelten 12 Monate.
 */
import { z } from "zod";
import { type BBox, haversineMeters, inBounds } from "../../../src/domain/geo.ts";
import {
  networkOf,
  REGION_IDS,
  REGIONS,
  type RegionId,
  regionsOf,
  territoryStatus,
} from "../../../src/domain/regions.ts";
import type { Provider } from "../../../src/domain/schema.ts";
import { addDays } from "../../../src/domain/time.ts";
import { normalizeAddress, placeKey, sameStreetAddress } from "../lib/address.ts";
import { Ort } from "../lib/discover-state.ts";
import type { LookUp } from "../lib/found-places.ts";
import { plain } from "../lib/place-evidence.ts";
import { defaultCacheDir, readCache, writeCache } from "./cache.ts";
import { fetchJson, withParams } from "./http.ts";

export interface GeoResult {
  lat: number;
  lon: number;
  district?: string;
  /** Adresse aus `addressdetails` („Straße Nr, PLZ Ort“ bzw. „Name, PLZ Ort“), beim Katalog dessen Adresse */
  display: string;
  /** Gemeinde aus `addressdetails` (Plan 0050, S2c); `null`: keine geliefert oder Koordinaten als Eingabe */
  municipality?: string | null;
  county?: string;
  /** Treffer aus dem Katalog: dessen Region statt Gemeinde und Kreis */
  catalogRegion?: RegionId;
}

export type GeoOutcome =
  | {
      kind: "treffer";
      geo: GeoResult;
      /** 0: ohne Anfrage (Katalog, Koordinaten) */
      stufe: 0 | 1 | 2 | 3;
    }
  | { kind: "kein-treffer" }
  | { kind: "ausfall"; grund: string };

interface GeocodeQuery {
  region: RegionId;
  /** Name des Orts (Turnhalle, Bad) für Stufe 3, falls die Adresse keinen nennt; Teil des Cache-Schlüssels */
  venueName?: string;
}

export interface GeocoderOptions {
  /** YYYY-MM-DD, für Alter der Cache-Einträge und `datum` neuer Orte */
  today: string;
  /**
   * Zahl der Netze mit Anbietern (`networkCount`): So viele Läufe können zugleich fragen, und jeder hält das Vielfache
   * des Abstands (Plan 0104, E8). Von Hand 1
   */
  networks: number;
  /** Orte des Katalogs im Lauf je Region, Schlüssel `normalizeAddress(adresse).text` (im Eval nach dem Ausblenden) */
  known?: ReadonlyMap<string, readonly GeoResult[]>;
  /** `orte` aus `data/discover/<region>.json`, auch im Trockenlauf und im Eval gelesen */
  orte?: Partial<Record<RegionId, Readonly<Record<string, Ort>>>>;
  /** Standard `~/.cache/zwergenplan` (`io/cache.ts`) */
  cacheDir?: string;
  fetchImpl?: typeof fetch;
  clock?: { now(): number; sleep(ms: number): Promise<void> };
  /** Beendet auch die Wartezeit vor einer Anfrage; danach ist jeder Ort ein Ausfall */
  signal?: AbortSignal;
  /** Darf noch eine Anfrage hinaus? `requests` sind die bisherigen dieses Laufs */
  mayRequest?: (requests: number) => boolean;
}

export interface Geocoder {
  geocode(address: string, query: GeocodeQuery): Promise<GeoOutcome>;
  /** Wie `geocode`, aber nur ein Treffer mit dieser Straße und Hausnummer zählt (Plan 0077, E2) */
  geocodeExact(address: string, query: GeocodeQuery): Promise<GeoOutcome>;
  /** Nur ein Name, keine Anschrift (Plan 0077, E2): gleich Stufe 3, denn Stufe 1 nähme auch, was nur ähnlich heißt */
  geocodeName(name: string, query: Pick<GeocodeQuery, "region"> & { area?: string | undefined }): Promise<GeoOutcome>;
  /** Treffer aus Nominatim in diesem Lauf, für `orte` der Region */
  newOrte(region: RegionId): Record<string, Ort>;
  stats(): { requests: number; waitMs: number };
}

/** Policy: regelmäßig laufende Skripte höchstens 4 Anfragen pro Minute, und zwar alle zusammen (`networks`) */
export const MIN_GAP_MS = 15_000;
const HIT_DAYS = 365;
const MISS_DAYS = 30;
const CACHE_FILE = "geocode-v3.json";
const UA = "zwergenplan-pipeline/1.0 (+https://zwergenplan.app/impressum/)";
const URL_SEARCH = "https://nominatim.openstreetmap.org/search";
const COORD = /^\s*(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)\s*$/;

/** Stufe 3: benannte Orte ohne Postadresse (OSM `category=type`) */
const NAMED_PLACES = new Set([
  "leisure=sports_centre",
  "leisure=sports_hall",
  "leisure=swimming_pool",
  "amenity=school",
  "amenity=place_of_worship",
  "amenity=community_centre",
  "amenity=kindergarten",
  "amenity=library",
  "building=church",
]);

const Hit = z.object({
  lat: z.coerce.number(),
  lon: z.coerce.number(),
  name: z.string().optional(),
  category: z.string().optional(),
  type: z.string().optional(),
  address: z.record(z.string(), z.string()).optional(),
  /** Süd, Nord, West, Ost */
  boundingbox: z.tuple([z.coerce.number(), z.coerce.number(), z.coerce.number(), z.coerce.number()]).optional(),
});
type Hit = z.infer<typeof Hit>;

/** Ein Eintrag des Lauf-Caches; ungültige verwirft das Lesen einzeln */
/**
 * Stand des Verfahrens für „kein Treffer“ (S3-Korrekturen, K2, K3): Ein `kein` aus einem früheren Stand (ohne `stand`)
 * gilt nicht, sonst blieben Adressen, die das Verfahren jetzt findet, bis zu 30 Tage ohne Treffer. Treffer bleiben.
 */
const MISS_STAND = 2;
const CacheEntry = z.union([
  z.strictObject({ treffer: Ort }),
  z.strictObject({ kein: z.iso.date(), stand: z.number().int().optional() }),
]);
type CacheEntry = z.infer<typeof CacheEntry>;
type RunCache = Partial<Record<string, Record<string, CacheEntry>>>;

function readRunCache(dir: string): RunCache {
  const raw = readCache<unknown>(CACHE_FILE, dir);
  const out: RunCache = {};
  if (typeof raw !== "object" || raw === null) return out;
  for (const [region, entries] of Object.entries(raw)) {
    if (typeof entries !== "object" || entries === null) continue;
    const valid: Record<string, CacheEntry> = {};
    for (const [key, entry] of Object.entries(entries)) {
      const parsed = CacheEntry.safeParse(entry);
      if (parsed.success) valid[key] = parsed.data;
    }
    out[region] = valid;
  }
  return out;
}

const fresh = (datum: string, today: string, days: number) => addDays(datum, days) > today;
/** vor S2c gespeichert, ohne Gemeinde: neu anfragen (Plan 0050, S2c) */
const usable = (o: Ort, today: string) => o.gemeinde !== undefined && fresh(o.datum, today, HIT_DAYS);

/**
 * Gemeinde vor Ortsteil: `village` nennt auch Ortsteile (Kraftshof in Nürnberg, Wachendorf in Cadolzburg).
 * `municipality` ist im Landkreis oft die Verwaltungsgemeinschaft („Veitsbronn (VGem)“ für Seukendorf), keine Gemeinde.
 */
function municipalityOf(hit: Hit): string | null {
  const a = hit.address ?? {};
  const municipality = a["municipality"]?.endsWith("(VGem)") ? undefined : a["municipality"];
  return a["city"] ?? a["town"] ?? municipality ?? a["village"] ?? null;
}

function addressOf(hit: Hit): string | undefined {
  const a = hit.address ?? {};
  const city = a["city"] ?? a["town"] ?? a["village"] ?? a["municipality"];
  const place = [a["postcode"], city].filter(Boolean).join(" ");
  const road = a["road"] ? [a["road"], a["house_number"]].filter(Boolean).join(" ") : hit.name;
  const text = [road, place].filter(Boolean).join(", ");
  return text || undefined;
}

const toOrt = (hit: Hit, stufe: 1 | 2 | 3, today: string, fallback: string): Ort => {
  const a = hit.address ?? {};
  const district = a["suburb"] ?? a["city_district"] ?? a["quarter"];
  const county = a["county"];
  return {
    lat: hit.lat,
    lon: hit.lon,
    adresse: addressOf(hit) ?? fallback,
    stufe,
    ...(district ? { district } : {}),
    gemeinde: municipalityOf(hit),
    ...(county ? { landkreis: county } : {}),
    datum: today,
  };
};

/** Eine „Realschule“ gibt es mehrmals; nur ein Name, der einen einzigen Ort meint, sagt, wo etwas stattfindet */
const ONE_PLACE_METERS = 200;
const isOnePlace = ([first, ...more]: readonly Hit[]) =>
  first !== undefined && more.every((h) => haversineMeters(first, h) <= ONE_PLACE_METERS);

/** So lang ist eine Straße höchstens, wenn ihre Mitte für eine Hausnummer genügt, die OpenStreetMap nicht kennt */
const SHORT_STREET_METERS = 600;
/** So viele Abschnitte einer Straße fragt er ab; sind es mehr, ist sie nicht kurz */
const MAX_SECTIONS = 40;
/** auf etwa einen Meter */
const middle = (a: number, b: number) => Math.round((a + b) * 50_000) / 100_000;
const splitStreet = (street: string) => {
  const at = street.search(/ \d/);
  return { road: street.slice(0, at), number: street.slice(at + 1) };
};
/**
 * Die Mitte der genannten Straße, wenn sie kurz ist und es sie nur einmal gibt; die Hausnummer bleibt die der Seite.
 * `sections` sind alle ihre Abschnitte, auch die in anderen Orten
 */
function shortStreet(street: string, sections: readonly Hit[]): Hit | undefined {
  const { road, number } = splitStreet(street);
  const own = sections.filter(
    (h) => h.category === "highway" && h.address?.["road"]?.toLowerCase() === road.toLowerCase(),
  );
  const [first] = own;
  const boxes = own.flatMap((h) => (h.boundingbox ? [h.boundingbox] : []));
  if (!first || sections.length >= MAX_SECTIONS || boxes.length < own.length) return undefined;
  const south = Math.min(...boxes.map((b) => b[0]));
  const north = Math.max(...boxes.map((b) => b[1]));
  const west = Math.min(...boxes.map((b) => b[2]));
  const east = Math.max(...boxes.map((b) => b[3]));
  if (haversineMeters({ lat: south, lon: west }, { lat: north, lon: east }) > SHORT_STREET_METERS) return undefined;
  const { postcode: _, ...rest } = first.address ?? {};
  // Liegt sie in zwei Postleitzahlen, weiß niemand, welche für diese Hausnummer gilt
  const codes = new Set(own.map((h) => h.address?.["postcode"]));
  const [code] = codes.size === 1 ? codes : [];
  return {
    ...first,
    lat: middle(south, north),
    lon: middle(west, east),
    address: { ...rest, road, house_number: number, ...(code ? { postcode: code } : {}) },
  };
}

/** Heißt der Treffer so? Sonst wird aus einem „Haus der Familie“ die Kirche „Heilige Familie“ */
const isNamed = (h: Hit, name: string) => {
  const words = (text: string) => plain(text).match(/[\p{L}\d]{3,}/gu) ?? [];
  const own = new Set(words(h.name ?? ""));
  return words(name).every((word) => own.has(word));
};

/** `frei` nimmt den besten Treffer (Entdecken), `genau` nur die genannte Hausnummer, `name` nur einen eindeutigen Namen */
type Mode = "frei" | "genau" | "name";
/** Eigene Schlüssel: Zu „90408 Nürnberg | Kita“ merkte sich `frei` womöglich die Stadtmitte */
const KEY_PREFIX: Record<Mode, string> = { frei: "", genau: "genau: ", name: "nur Name: " };

const toGeo = (o: Ort): GeoResult => ({
  lat: o.lat,
  lon: o.lon,
  display: o.adresse,
  ...(o.district ? { district: o.district } : {}),
  ...(o.gemeinde !== undefined ? { municipality: o.gemeinde } : {}),
  ...(o.landkreis ? { county: o.landkreis } : {}),
});

/** Wartet, höchstens bis zum Abbruch; der wirft */
async function untilAbort(waiting: Promise<void>, signal: AbortSignal | undefined): Promise<void> {
  if (!signal) return waiting;
  signal.throwIfAborted();
  let stop = () => {};
  const aborted = new Promise<never>((_, reject) => {
    stop = () => reject(new Error("Lauf abgebrochen"));
    signal.addEventListener("abort", stop, { once: true });
  });
  try {
    await Promise.race([waiting, aborted]);
  } finally {
    signal.removeEventListener("abort", stop);
  }
}

const viewbox = (b: BBox) => `${b.minLon},${b.maxLat},${b.maxLon},${b.minLat}`;

export function createGeocoder(o: GeocoderOptions): Geocoder {
  const dir = o.cacheDir ?? defaultCacheDir();
  const clock = o.clock ?? { now: () => Date.now(), sleep: (ms: number) => new Promise((r) => setTimeout(r, ms)) };
  const runCache = readRunCache(dir);
  const misses = new Set<string>();
  const found: Partial<Record<RegionId, Record<string, Ort>>> = {};
  let last = Number.NEGATIVE_INFINITY;
  let requests = 0;
  let waitMs = 0;
  /** Nominatim sperrt uns (403, 429): Bis zum Ende des Laufs fragt er nicht mehr */
  let isBlocked = false;
  // seriell: parallele Kandidaten warten in einer Schlange, der Abstand gilt über alle (E4.7)
  let queue: Promise<unknown> = Promise.resolve();

  async function request(params: Record<string, string | number>): Promise<Hit[]> {
    if (isBlocked) throw new Error("Geocoder hat diesen Lauf gesperrt");
    if (o.mayRequest?.(requests) === false) throw new Error("keine Anfrage mehr in diesem Lauf");
    const wait = last + MIN_GAP_MS * o.networks - clock.now();
    if (wait > 0) {
      waitMs += wait;
      await untilAbort(clock.sleep(wait), o.signal);
    }
    last = clock.now();
    requests++;
    const url = withParams(URL_SEARCH, { format: "jsonv2", addressdetails: 1, countrycodes: "de", ...params });
    // keine Wiederholung: jede wäre eine weitere Anfrage; ein Ausfall macht einen Klärfall (E5)
    const body = await fetchJson(url, {
      headers: { "User-Agent": UA },
      retries: 0,
      ...(o.fetchImpl ? { fetchImpl: o.fetchImpl } : {}),
    });
    if (body === undefined) throw new Error(`HTTP 404 für ${URL_SEARCH}`);
    return z.array(Hit).parse(body);
  }

  async function nominatim(address: string, q: GeocodeQuery, mode: Mode = "frei"): Promise<Ort | undefined> {
    const isName = mode === "name";
    const { bbox, name: regionName, territory } = REGIONS[q.region];
    const a = normalizeAddress(address);
    // Allein stehend hält `normalizeAddress` eine Stadt für einen Namen
    const town = isName && a.name !== a.streetName ? a.name : undefined;
    const city = a.city ?? town ?? regionName;
    // „Nürnberg-Eibach“: Nominatim kennt nur die Stadt als `city`
    const structuredCity = city.startsWith(`${regionName}-`) ? regionName : city;
    const inRegion = (h: Hit) => inBounds(h, bbox);
    const status = (h: Hit) =>
      territoryStatus(territory, { municipality: municipalityOf(h), county: h.address?.["county"] });
    // Plan 0050, S2c: je Stufe gilt der erste Treffer im Gebiet (unbekannte Gemeinde zählt dazu). Liegt einer nur in der
    // bbox (Erlangen für Nürnberg), läuft die nächste Stufe; gilt erst, wenn keine einen im Gebiet findet.
    // S3-Korrekturen, K3: ebenso ein Treffer außerhalb der bbox, der in der bbox einer anderen Region (Kraftshof für
    // Fürth) oder in einem Kreis des Gebiets einer Region liegt (Cadolzburg-West); über Region und Verbleib entscheidet das Aufnehmen.
    // Außerhalb aller bboxen zählt nur der Kreis, nicht der Gemeindename: Fürth im Odenwald heißt auch „Fürth“, liegt
    // aber im Kreis Bergstraße und bleibt „kein Treffer“
    let outside: Ort | undefined;
    // Kreis im Gebiet irgendeiner Region des Netzes, nicht nur der angefragten: Cadolzburg-West ist im Nürnberger Lauf ebenso
    // „außerhalb“ wie im Fürther (Review 8, Minor)
    const nearby = (h: Hit) =>
      regionsOf(networkOf(q.region)).some(
        (r) =>
          inBounds(h, REGIONS[r].bbox) || REGIONS[r].territory.counties?.includes(h.address?.["county"] ?? "") === true,
      );
    // „Weberstraße 5“ trifft auch „Helene-Weber-Straße 5“, oft zuerst
    const isExact = (h: Hit) => mode !== "genau" || sameStreetAddress(address, addressOf(h) ?? "");
    const pick = (found: Hit[], stufe: 1 | 2 | 3, fallback: string): Ort | undefined => {
      const hits = found.filter(isExact);
      const hit = hits.find((h) => inRegion(h) && status(h) !== "draussen");
      const near = hits.find((h) => inRegion(h)) ?? hits.find(nearby);
      if (!hit && near) outside ??= toOrt(near, stufe, o.today, fallback);
      return hit && toOrt(hit, stufe, o.today, fallback);
    };
    const asked = new Set<string>();
    const freeText = async (text: string, accept: (h: Hit) => boolean): Promise<Hit[]> => {
      if (asked.has(text)) return [];
      asked.add(text);
      return (await request({ q: text, limit: 5 })).filter(accept);
    };

    const box = { viewbox: viewbox(bbox), bounded: 1 };
    // Nennt die Seite keine Stadt, muss es die Anschrift im Gebiet genau einmal geben: Eine Bahnhofstraße 5 hat jeder Ort
    if (mode === "genau" && !a.city && !a.postcode) {
      const hits = (await request({ q: a.text, ...box, limit: 10 })).filter(
        (h) => isExact(h) && inRegion(h) && status(h) !== "draussen",
      );
      if (hits.length > 0) return isOnePlace(hits) ? pick(hits, 1, a.text) : undefined;
    }
    const one = !isName && pick(await freeText(a.city ? a.text : `${a.text}, ${regionName}`, () => true), 1, a.text);
    if (one) return one;
    // auch ein Straßenname ohne Hausnummer aus dem Namen (Turnhalle am Fürreuthweg, Prüffall djk-eibach); nach einem
    // Fehlschlag einmal ohne vorangestellten Ortstyp („Turnhalle Friedrich-Ebert-Straße 21“, S3-Korrekturen, K2)
    for (const street of isName ? [] : [a.street ?? a.streetName, a.streetCore]) {
      if (!street) continue;
      const params = {
        street,
        city: structuredCity,
        ...(a.postcode ? { postalcode: a.postcode } : {}),
        ...box,
        limit: 5,
      };
      const two = pick(await request(params), 2, a.text);
      if (two) return two;
    }
    if (mode === "genau" && a.street) {
      // `dedupe` fasste die Abschnitte einer Straße zusammen und nennte nur einen
      const { road } = splitStreet(a.street);
      const where = a.city || a.postcode ? { city: structuredCity } : {};
      const code = a.postcode ? { postalcode: a.postcode } : {};
      const sections = await request({ street: road, ...where, ...code, ...box, dedupe: 0, limit: MAX_SECTIONS });
      const street = shortStreet(a.street, sections);
      const four = street && pick([street], 2, a.text);
      if (four) return four;
    }
    // ein Name in der Adresse geht vor; der Ortsname des Modells ist oft allgemein („Kursraum“) und kommt danach
    // „Sporthalle der KGS Buchenstraße“ heißt in OpenStreetMap „KGS Buchenstraße“
    const [room = "", rest = ""] = (isName && q.venueName?.split(/ (?:der|des) (?=\p{Lu})/u)) || [];
    const core = /(?:halle|saal|raum|aula)$/iu.test(room) && rest.includes(" ") ? rest : undefined;
    for (const name of new Set(
      [isName ? undefined : a.name, q.venueName, core].filter((n): n is string => Boolean(n)),
    )) {
      // „Realschule, Florastraße“: Die Straße ohne Hausnummer grenzt den Namen ein
      const where = isName && a.streetName ? `${a.streetName}, ${city}` : city;
      const hits = await freeText(
        `${name}, ${where}`,
        (h) => NAMED_PLACES.has(`${h.category}=${h.type}`) && (!isName || isNamed(h, name)),
      );
      if (isName && !isOnePlace(hits)) continue;
      const three = pick(hits, 3, `${name}, ${city}`);
      if (three) return three;
    }
    return outside;
  }

  async function lookup(address: string, q: GeocodeQuery, mode: Mode = "frei"): Promise<GeoOutcome> {
    const isName = mode === "name";
    const m = COORD.exec(address);
    if (m)
      return {
        kind: "treffer",
        stufe: 0,
        geo: { lat: Number(m[1]), lon: Number(m[2]), display: address, municipality: null },
      };
    const known = isName ? undefined : o.known?.get(normalizeAddress(address).text);
    const atKnown = known?.find((g) => g.catalogRegion === q.region) ?? known?.[0];
    if (atKnown) return { kind: "treffer", stufe: 0, geo: atKnown };
    const key = `${KEY_PREFIX[mode]}${placeKey(address, q.venueName)}`;
    const inState = found[q.region]?.[key] ?? o.orte?.[q.region]?.[key];
    if (inState && usable(inState, o.today)) return { kind: "treffer", stufe: inState.stufe, geo: toGeo(inState) };
    if (misses.has(`${q.region}|${key}`)) return { kind: "kein-treffer" };
    const cached = runCache[q.region]?.[key];
    if (cached && "treffer" in cached && usable(cached.treffer, o.today)) {
      found[q.region] = { ...found[q.region], [key]: cached.treffer };
      return { kind: "treffer", stufe: cached.treffer.stufe, geo: toGeo(cached.treffer) };
    }
    if (cached && "kein" in cached && cached.stand === MISS_STAND && fresh(cached.kein, o.today, MISS_DAYS))
      return { kind: "kein-treffer" };

    let ort: Ort | undefined;
    try {
      ort = await nominatim(address, q, mode);
    } catch (e) {
      const grund = e instanceof Error ? e.message : String(e);
      isBlocked ||= /HTTP (?:403|429)/.test(grund);
      return { kind: "ausfall", grund };
    }
    if (ort) found[q.region] = { ...found[q.region], [key]: ort };
    else misses.add(`${q.region}|${key}`);
    runCache[q.region] = {
      ...runCache[q.region],
      [key]: ort ? { treffer: ort } : { kein: o.today, stand: MISS_STAND },
    };
    writeCache(CACHE_FILE, runCache, dir);
    return ort ? { kind: "treffer", stufe: ort.stufe, geo: toGeo(ort) } : { kind: "kein-treffer" };
  }

  const enqueue = (run: () => Promise<GeoOutcome>) => {
    const next = queue.then(run);
    queue = next.catch(() => undefined);
    return next;
  };
  return {
    geocode: (address, q) => enqueue(() => lookup(address, q)),
    geocodeExact: (address, q) => enqueue(() => lookup(address, q, "genau")),
    geocodeName: (name, { region, area = "" }) => enqueue(() => lookup(area, { region, venueName: name }, "name")),
    newOrte: (region) => ({ ...found[region] }),
    stats: () => ({ requests, waitMs }),
  };
}

/** Der Geocoder für das Ortsbuch eines Anbieters (Plan 0077, E2) */
export const lookUpIn =
  (geocoder: Pick<Geocoder, "geocodeExact" | "geocodeName">, region: RegionId): LookUp =>
  (place) =>
    "address" in place
      ? geocoder.geocodeExact(place.address, { region, venueName: place.name })
      : geocoder.geocodeName(place.name, { region, area: place.area });

/**
 * Prüffälle (Plan 0050, S1): Eingaben wie vom Modell geliefert, erwartete Lage aus dem Katalog. Die Unit-Tests
 * spielen die Aufzeichnungen ab; `pipeline geocode --faelle` fragt einmal live, ohne Katalog und Caches.
 */
export const GeocodeFaelle = z.strictObject({
  toleranzM: z.number().positive(),
  faelle: z.array(
    z.strictObject({
      anbieter: z.string(),
      eingabe: z.string().min(1),
      venueName: z.string().optional(),
      region: z.enum(REGION_IDS),
      /** `null`: richtig ist „kein Treffer“ (Ort ohne Namen in OSM) */
      erwartet: z.strictObject({ lat: z.number(), lon: z.number() }).nullable(),
      /** erwarteter Status im Gebiet der Region (Plan 0050, S2c); der Gemeindename ist dafür zu unzuverlässig (VGem) */
      gebiet: z.enum(["drin", "draussen"]).optional(),
      notiz: z.string().optional(),
    }),
  ),
});
export type GeocodeFaelle = z.infer<typeof GeocodeFaelle>;

export interface FallErgebnis {
  eingabe: string;
  outcome: GeoOutcome;
  abstandM?: number;
  ok: boolean;
}

export async function checkFaelle(file: GeocodeFaelle, geocoder: Geocoder): Promise<FallErgebnis[]> {
  const out: FallErgebnis[] = [];
  for (const f of file.faelle) {
    const outcome = await geocoder.geocode(f.eingabe, {
      region: f.region,
      ...(f.venueName ? { venueName: f.venueName } : {}),
    });
    const abstandM =
      outcome.kind === "treffer" && f.erwartet ? Math.round(haversineMeters(outcome.geo, f.erwartet)) : undefined;
    out.push({
      eingabe: f.eingabe,
      outcome,
      ...(abstandM === undefined ? {} : { abstandM }),
      ok:
        (f.erwartet === null
          ? outcome.kind === "kein-treffer"
          : abstandM !== undefined && abstandM <= file.toleranzM) &&
        (f.gebiet === undefined ||
          (outcome.kind === "treffer" && territoryStatus(REGIONS[f.region].territory, outcome.geo) === f.gebiet)),
    });
  }
  return out;
}

/** Schlüssel einer Aufzeichnung: Suchparameter sortiert, ohne Host */
export const recordingKey = (url: string): string =>
  [...new URL(url).searchParams]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");

/** Orte des Katalogs als `known` (Schlüssel: normalisierte Adresse) */
export function knownPlaces(catalog: readonly Provider[]): Map<string, GeoResult[]> {
  const out = new Map<string, GeoResult[]>();
  for (const p of catalog)
    for (const v of p.role === "anbieter" ? p.venues : []) {
      const geo = {
        lat: v.geo.lat,
        lon: v.geo.lon,
        display: v.address,
        ...(v.district ? { district: v.district } : {}),
        catalogRegion: p.region,
      };
      const key = normalizeAddress(v.address).text;
      out.set(key, [...(out.get(key) ?? []), geo]);
    }
  return out;
}
