/**
 * Orte, die eine Seite nennt und der Katalog nicht kennt (Plan 0077; ADR 0052), rein: was als derselbe Ort gilt, was die
 * Zeilen belegen, ob ein Treffer des Geocoders passt und wie der Ort heißt. Das Nachschlagen liefert der Aufrufer.
 */
import { haversineMeters, inBounds } from "../../../src/domain/geo.ts";
import { slug } from "../../../src/domain/ids.ts";
import { REGION_IDS, REGIONS, territoryStatus } from "../../../src/domain/regions.ts";
import type { Anbieter, Venue } from "../../../src/domain/schema.ts";
import { daysBetween } from "../../../src/domain/time.ts";
import { normalizeAddress, ROOM, sameStreetAddress } from "./address.ts";
import { OUR_TOWNS } from "./our-area.ts";
import { namesOf, plain, worded } from "./place-evidence.ts";
import type { FoundPlace } from "./raw.ts";

/** So nennt ihn das Modell, abgeschrieben von der Seite */
export interface StatedPlace {
  name?: string | undefined;
  address?: string | undefined;
}

/** Was aus einem genannten Ort wird */
export type Placement =
  /** Er steht im Katalog oder ist gefunden */
  | { kind: "ort"; venueId: string }
  /** Seine Lage ist noch offen */
  | { kind: "wartet"; venueId: string }
  /** Er lässt sich nicht zuordnen; `name` steht so auf der Seite und dient nur der Anzeige */
  | { kind: "unklar"; name?: string }
  /** sicher außerhalb des Gebiets: nur mit voller Anschrift, ein gleichnamiges Haus gibt es auch anderswo */
  | { kind: "draussen" };

/** Treffer des Geocoders (`GeoOutcome`), soweit er hier zählt */
export type Lookup =
  | {
      kind: "treffer";
      geo: {
        lat: number;
        lon: number;
        display: string;
        district?: string;
        municipality?: string | null;
        county?: string;
      };
    }
  | { kind: "kein-treffer" }
  | { kind: "ausfall"; grund: string };
/** Ohne Hausnummer gibt es nur einen Namen; `area` ist dann, was die Seite an Postleitzahl und Ort dazu nennt */
export type LookUp = (place: { name: string; address: string } | { name: string; area?: string }) => Promise<Lookup>;

const MAX_NAME = 80;
/** Kontakt statt Name: Klammeraffe oder eine lange Ziffernfolge */
const CONTACT = /@|\d[\d /()-]{4,}\d/;
const cleanName = (name: string | undefined) => {
  const text = name?.replace(/\s+/g, " ").trim();
  return text && text.length >= 3 && text.length <= MAX_NAME && !CONTACT.test(text) ? text : undefined;
};

/** Eine Straße erkennt schon `normalizeAddress`; „134/136“ ist keine Telefonnummer */
const cleanStreet = (street: string | undefined) =>
  street && street.length <= MAX_NAME && !street.includes("@") ? street : undefined;

/** Ein genannter Ort in seinen Teilen; nur was so zerfällt, geht weiter: nie der Text, wie das Modell ihn schrieb */
interface Parts {
  /** mit Hausnummer; „Festplatz, 90402 Nürnberg“ hat keine und wird wie ein Name gesucht */
  street?: string | undefined;
  /** nur der Straßenname; grenzt einen Namen ein („Realschule, Florastraße“) */
  road?: string | undefined;
  postcode?: string | undefined;
  city?: string | undefined;
  name?: string | undefined;
}
const TOWNS = new Set([...Object.values(REGIONS).map((r) => r.name), ...OUR_TOWNS].map((town) => town.toLowerCase()));
function partsOf(stated: StatedPlace): Parts {
  const parts = normalizeAddress(stated.address ?? "");
  const { street, streetCore, postcode } = parts;
  // Allein stehend hält `normalizeAddress` eine Stadt für einen Namen
  const isTown = parts.name !== undefined && TOWNS.has(parts.name.toLowerCase());
  const road = parts.streetName;
  const [city, name] = isTown
    ? [parts.city ?? parts.name, undefined]
    : [parts.city, parts.name === road ? undefined : parts.name];
  // „Nürnberg-Langwasser“ heißt im Geocoder „Nürnberg“
  const town = Object.values(REGIONS).find((r) => city?.startsWith(`${r.name}-`) || city?.startsWith(`${r.name} `));
  return {
    // „gegenüber Lindenweg 4“, „Turnhalle Fürther Straße 4“, aber nicht „Bad Windsheimer Straße 5“
    street: cleanStreet(
      streetCore && (/^\S+ \d/.test(streetCore) || ROOM.test(street?.split(" ")[0] ?? "")) ? streetCore : street,
    ),
    road: cleanName(road),
    postcode,
    city: cleanName(town?.name ?? city),
    name: cleanName(stated.name) ?? cleanName(name),
  };
}
const townOf = ({ postcode, city }: Parts) => [postcode, city].filter(Boolean).join(" ") || undefined;
const areaOf = (p: Parts) => [p.street ? undefined : p.road, townOf(p)].filter(Boolean).join(", ") || undefined;
const addressOf = (p: Parts) => (p.street ? [p.street, areaOf(p)].filter(Boolean).join(", ") : undefined);

const has = (source: string, text: string | undefined) =>
  text !== undefined && worded(source).includes(worded(text)) ? text : undefined;

/**
 * Was davon der Text belegt: die Straße mit ihrer Hausnummer, sonst der Name; Postleitzahl und Ort nur, wenn sie
 * dastehen. Ohne Beleg stammt der Ort vielleicht aus dem Gedächtnis des Modells.
 */
export function evidencedPlace(stated: StatedPlace, source: string): StatedPlace | undefined {
  const parts = partsOf(stated);
  // „Lindenstraße 4a“ steht auch als „Lindenstr.4 a“ da
  const packed = (text: string) => plain(text).replace(/ (?=\d)|(?<=\d) (?=[a-z](?![\p{L}\d]))/gu, "");
  // Zeile für Zeile: In Kurslisten steht unter „Florensstraße 28“ gleich die Kursnummer. Als Ganzes, falls umgebrochen
  const isThere = (street: string) =>
    [...source.split("\n"), source].some((text) =>
      packed(text)
        .split(packed(street))
        .slice(1)
        .some((after) => !/^[\p{L}\d]/u.test(after)),
    );
  const own = {
    street: parts.street && isThere(parts.street) ? parts.street : undefined,
    road: parts.road && plain(source).includes(plain(parts.road)) ? parts.road : undefined,
    postcode: has(source, parts.postcode),
    city: has(source, parts.city),
    name: has(source, parts.name),
  };
  if (own.street === undefined && (parts.street !== undefined || own.name === undefined)) return undefined;
  const address = addressOf(own) ?? areaOf(own);
  return { ...(own.name ? { name: own.name } : {}), ...(address ? { address } : {}) };
}

/** Wie ein Ort ohne brauchbare Anschrift auf der Website heißt */
export const shownName = (stated: StatedPlace): string | undefined => {
  const { name, street } = partsOf(stated);
  return name ?? street;
};

/**
 * Steht die genannte Straße nicht da, wohl aber der Name, dient er nur der Anzeige (Plan 0086, E2), nie der Suche: Mit
 * einer erfundenen Straße landete „Gemeindehaus, 90408 Nürnberg“ sonst am Gemeindehaus eines anderen Stadtteils.
 */
export const evidencedName = (stated: StatedPlace, source: string): string | undefined =>
  has(source, partsOf(stated).name);

const UNSTATED =
  /^(?:[nk]\. ?a\.?|(?:(?:kurs|treff)?ort )?(?:folgt|(?:noch )?offen|unbekannt|nicht angegeben|noch nicht bekannt|wird noch bekannt ?gegeben|steht noch nicht fest))$/iu;
/** Der Text sagt selbst, dass der Ort fehlt („n. A.“): Dann ist es auch nicht der Hauptort */
export const isUnstated = ({ name = "", address = "" }: StatedPlace, source: string): boolean => {
  const said = (name || address).trim();
  return UNSTATED.test(said) && source.toLowerCase().includes(said.toLowerCase());
};

/** Widersprechen sich Straßenname, Postleitzahl oder, wo eine fehlt, der Ort? */
const isElsewhere = (a: Parts, b: Parts) =>
  (a.road !== undefined && b.street !== undefined && !plain(b.street).startsWith(plain(a.road))) ||
  (a.postcode && b.postcode
    ? a.postcode !== b.postcode
    : a.city !== undefined && b.city !== undefined && a.city.toLowerCase() !== b.city.toLowerCase());

/**
 * Der Ort des Anbieters, der gemeint ist: gleiche Anschrift (bei mehreren der erste, also der aus dem Katalog), sonst
 * gleicher Name. Ein Name zählt nur, wenn ihn genau einer trägt und keine andere Straße, Postleitzahl oder Stadt
 * dabeisteht: Ein „Gemeindehaus“ gibt es überall.
 */
export function knownVenue<V extends Pick<Venue, "name" | "address">>(
  stated: StatedPlace,
  venues: readonly V[],
): V | undefined {
  const parts = partsOf(stated);
  const address = addressOf(parts);
  if (address) return venues.find((v) => sameStreetAddress(address, v.address));
  const { name } = parts;
  if (!name) return undefined;
  const [only, ...more] = venues.filter(
    (v) => !isElsewhere(parts, partsOf(v)) && namesOf(v).some((n) => n === worded(name)),
  );
  return more.length > 0 ? undefined : only;
}

/** So nah liegt ein benannter Ort höchstens an einem bekannten, wenn er dazugehört */
const SAME_SITE_METERS = 100;

/** Was ein Treffer für den genannten Ort bedeutet */
export function judgeHit(
  stated: StatedPlace,
  { geo }: Extract<Lookup, { kind: "treffer" }>,
  { region, venues }: Pick<Anbieter, "region" | "venues">,
):
  | { kind: "ort" }
  | { kind: "unpassend" }
  | { kind: "bekannt"; venue: Venue }
  /** `isSure` nur mit voller Anschrift und nur, wenn es in keiner unserer Regionen liegt */
  | { kind: "draussen"; isSure: boolean } {
  const parts = partsOf(stated);
  const address = addressOf(parts);
  // Der Geocoder kennt manche Hausnummer nicht und nennt dann nur die Straße, oder eine gleichnamige in anderer Stadt
  if (address ? !sameStreetAddress(address, geo.display) : isElsewhere(parts, partsOf({ address: geo.display })))
    return { kind: "unpassend" };
  const place = { municipality: geo.municipality, county: geo.county };
  const isOurs = REGION_IDS.some((id) => territoryStatus(REGIONS[id].territory, place) !== "draussen");
  if (!isOurs || !inBounds(geo, REGIONS[region].bbox)) {
    // Ein Fürther Anbieter in Nürnberg: Die Anschrift stimmt, nur zeigt die Karte seiner Region den Punkt nicht (ADR 0057)
    if (isOurs && address) return { kind: "unpassend" };
    return { kind: "draussen", isSure: !isOurs && address !== undefined && parts.postcode !== undefined };
  }
  const near = address ? undefined : venues.find((v) => haversineMeters(v.geo, geo) <= SAME_SITE_METERS);
  return near ? { kind: "bekannt", venue: near } : { kind: "ort" };
}

/** Eine ID hat höchstens 80 Zeichen; der Anbieter vorn trennt sie von denen anderer */
const MAX_ID = 76;

/** Der Eintrag für einen Ort, dessen Lage noch offen ist; `undefined`, wenn sich nichts Brauchbares merken lässt */
export function openPlace(
  providerId: string,
  stated: StatedPlace,
  o: { taken: ReadonlySet<string>; today: string },
): (FoundPlace & { address: string }) | undefined {
  const parts = partsOf(stated);
  const name = parts.name ?? parts.street;
  const address = addressOf(parts) ?? [name, areaOf(parts)].filter(Boolean).join(", ");
  if (!name || address.length < 5) return undefined;
  const base = `${providerId}-${slug(parts.street ?? name)}`.slice(0, MAX_ID).replace(/-+$/, "");
  const ids = [base, ...Array.from({ length: o.taken.size + 1 }, (_, i) => `${base}-${i + 2}`)];
  const id = ids.find((x) => !o.taken.has(x)) ?? base;
  return { id, name, address, since: o.today, reason: "ausfall", lastTry: o.today };
}

/** Womit der Geocoder sucht */
export function queryOf(stated: StatedPlace): Parameters<LookUp>[0] {
  const parts = partsOf(stated);
  const address = addressOf(parts);
  const name = parts.name ?? parts.street ?? "";
  const area = areaOf(parts);
  return address ? { name, address } : { name, ...(area ? { area } : {}) };
}

/** … und wenn sie feststeht. Was die Anschrift der Seite offen lässt, ergänzt der Treffer */
export function locatedPlace(
  { reason: _r, lastTry: _l, ...place }: FoundPlace,
  geo: Pick<Extract<Lookup, { kind: "treffer" }>["geo"], "lat" | "lon" | "display" | "district">,
  today: string,
): FoundPlace {
  const { street, postcode, city } = partsOf(place);
  const isWhole = place.address && street && city && (postcode || !partsOf({ address: geo.display }).postcode);
  const address = isWhole ? place.address : geo.display;
  const district = place.district ?? geo.district;
  return {
    ...place,
    address,
    geo: { lat: geo.lat, lon: geo.lon },
    foundOn: today,
    ...(district ? { district } : {}),
  };
}

/** „Kein Treffer“ gilt so lange wie beim Geocoder */
const MISS_DAYS = 30;
export const isDue = ({ geo, reason, lastTry }: FoundPlace, today: string): boolean =>
  geo === undefined &&
  lastTry !== undefined &&
  ((reason === "ausfall" && lastTry < today) ||
    (reason === "kein-treffer" && daysBetween(lastTry, today) >= MISS_DAYS));
