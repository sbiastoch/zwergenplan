/**
 * Orte, die eine Seite nennt und der Katalog nicht kennt (Plan 0077; ADR 0052), rein: was als derselbe Ort gilt, was die
 * Zeilen belegen, ob ein Treffer des Geocoders passt und wie der Ort heißt. Das Nachschlagen liefert der Aufrufer.
 */
import { haversineMeters, inBounds } from "../../../src/domain/geo.ts";
import { slug } from "../../../src/domain/ids.ts";
import { REGION_IDS, REGIONS, territoryStatus } from "../../../src/domain/regions.ts";
import type { Anbieter, Venue } from "../../../src/domain/schema.ts";
import { daysBetween } from "../../../src/domain/time.ts";
import { normalizeAddress, sameStreetAddress } from "./address.ts";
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
  /** außerhalb des Gebiets; `isSure` nur mit voller Anschrift, ein gleichnamiges Haus gibt es auch anderswo */
  | { kind: "draussen"; isSure: boolean };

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
/** `address` fehlt, wenn die Seite nur einen Namen nennt */
export type LookUp = (place: { name: string; address?: string }) => Promise<Lookup>;

const MAX_NAME = 80;
/** Kontakt statt Name: Klammeraffe oder eine lange Ziffernfolge */
const CONTACT = /@|\d[\d /()-]{6,}\d/;
const cleanName = (name: string | undefined) => {
  const text = name?.replace(/\s+/g, " ").trim();
  return text && text.length <= MAX_NAME && !CONTACT.test(text) ? text : undefined;
};
/** Mit Hausnummer; „Festplatz, 90402 Nürnberg“ hat keine und wird wie ein Name gesucht */
const streetOf = ({ address }: StatedPlace) => (address ? normalizeAddress(address).street : undefined);
const labelOf = (stated: StatedPlace): string | undefined => {
  const { name, text } = normalizeAddress(stated.address ?? "");
  return cleanName(stated.name) ?? cleanName(name) ?? cleanName(streetOf(stated) ?? text.split(",")[0]);
};

/**
 * Was davon der Text belegt: die Straße mit ihrer Hausnummer, sonst der Name. Ohne Beleg stammt der Ort vielleicht aus
 * dem Gedächtnis des Modells; ein unbelegter Name neben einer belegten Anschrift fällt weg.
 */
export function evidencedPlace(stated: StatedPlace, source: string): StatedPlace | undefined {
  const street = streetOf(stated);
  const name = [stated.name].flatMap((n) => (n && worded(source).includes(worded(n)) ? [n] : []))[0];
  if (street === undefined) return name ? { ...stated, name } : undefined;
  // „Lindenweg 4a“ steht auch als „Lindenweg 4 a“ da
  const packed = (text: string) => plain(text).replace(/(\d) (?=[a-z]\b)/g, "$1");
  const isThere = packed(source)
    .split(packed(street))
    .slice(1)
    .some((after) => !/^[\p{L}\d]/u.test(after));
  return isThere ? { address: stated.address, ...(name ? { name } : {}) } : undefined;
}

/**
 * Der Ort des Anbieters, der gemeint ist: gleiche Anschrift, sonst gleicher Name. Ein Name zählt nur, wenn keine andere
 * Straße oder Postleitzahl dabeisteht: Ein „Gemeindehaus“ gibt es überall. Bei mehreren gilt der erste, also der aus
 * dem Katalog.
 */
export function knownVenue<V extends Pick<Venue, "name" | "address">>(
  stated: StatedPlace,
  venues: readonly V[],
): V | undefined {
  const { address } = stated;
  if (address && streetOf(stated)) return venues.find((v) => sameStreetAddress(address, v.address));
  const code = address && normalizeAddress(address).postcode;
  const name = labelOf(stated);
  if (!name) return undefined;
  return venues.find((v) => {
    const own = normalizeAddress(v.address).postcode;
    return !(code && own && code !== own) && namesOf(v).some((n) => n.includes(worded(name)));
  });
}

/** So nah liegt ein benannter Ort höchstens an einem bekannten, wenn er dazugehört */
const SAME_SITE_METERS = 100;

/** Was ein Treffer für den genannten Ort bedeutet */
export function judgeHit(
  stated: StatedPlace,
  { geo }: Extract<Lookup, { kind: "treffer" }>,
  { region, venues }: Pick<Anbieter, "region" | "venues">,
): { kind: "ort" | "unpassend" } | { kind: "bekannt"; venueId: string } | { kind: "draussen"; isSure: boolean } {
  const { address } = stated;
  const hasStreet = streetOf(stated) !== undefined;
  // Der Geocoder kennt manche Hausnummer nicht und nennt dann nur die Straße, oder eine gleichnamige in anderer Stadt
  if (address && hasStreet && !sameStreetAddress(address, geo.display)) return { kind: "unpassend" };
  const place = { municipality: geo.municipality, county: geo.county };
  const isOurs = REGION_IDS.some((id) => territoryStatus(REGIONS[id].territory, place) !== "draussen");
  if (!isOurs || !inBounds(geo, REGIONS[region].bbox))
    return { kind: "draussen", isSure: hasStreet && normalizeAddress(address ?? "").postcode !== undefined };
  const near = hasStreet ? undefined : venues.find((v) => haversineMeters(v.geo, geo) <= SAME_SITE_METERS);
  return near ? { kind: "bekannt", venueId: near.id } : { kind: "ort" };
}

/** Eine ID hat höchstens 80 Zeichen; der Anbieter vorn trennt sie von denen anderer */
const MAX_ID = 76;
function placeId(providerId: string, stated: StatedPlace, taken: ReadonlySet<string>): string {
  const own = slug(streetOf(stated) ?? labelOf(stated) ?? "ort");
  const base = `${providerId}-${own}`.slice(0, MAX_ID).replace(/-+$/, "");
  const ids = [base, ...Array.from({ length: taken.size + 1 }, (_, i) => `${base}-${i + 2}`)];
  return ids.find((id) => !taken.has(id)) ?? base;
}

/** Der Eintrag für einen Ort, dessen Lage noch offen ist */
export function openPlace(
  providerId: string,
  stated: StatedPlace,
  o: { taken: ReadonlySet<string>; today: string },
): FoundPlace | undefined {
  const name = labelOf(stated);
  if (!name) return undefined;
  const { text } = normalizeAddress(stated.address ?? "");
  const address = text.length >= 5 ? text : name;
  if (address.length < 5) return undefined;
  const id = placeId(providerId, stated, o.taken);
  return { id, name, address, since: o.today, reason: "ausfall", lastTry: o.today };
}

/** … und wenn sie feststeht. Was die Anschrift der Seite offen lässt, ergänzt der Treffer */
export function locatedPlace(
  { reason: _r, lastTry: _l, ...place }: FoundPlace,
  geo: Extract<Lookup, { kind: "treffer" }>["geo"],
): FoundPlace {
  const { street, postcode, city } = normalizeAddress(place.address);
  const address = (street && postcode && city) || !normalizeAddress(geo.display).postcode ? place.address : geo.display;
  const district = place.district ?? geo.district;
  return { ...place, address, geo: { lat: geo.lat, lon: geo.lon }, ...(district ? { district } : {}) };
}

/** „Kein Treffer“ gilt so lange wie beim Geocoder */
const MISS_DAYS = 30;
export const isDue = ({ geo, reason, lastTry }: FoundPlace, today: string): boolean =>
  geo === undefined &&
  lastTry !== undefined &&
  ((reason === "ausfall" && lastTry < today) ||
    (reason === "kein-treffer" && daysBetween(lastTry, today) >= MISS_DAYS));
