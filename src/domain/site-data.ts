/**
 * Was die Oberfläche lädt (public/data/angebote.json): geprüfte Angebote, denormalisiert um
 * Anbietername und Ort. Das Schema kommt hier nur als Typ vor – kein zod im Client-Bundle.
 */
import type { DatasetSummary } from "./dataset.ts";
import type { MergedProvider } from "./found-venues.ts";
import type { GeoPoint } from "./geo.ts";
import type { NetworkId } from "./regions.ts";
import type { Offer, OffersFile, OpenVenue } from "./schema.ts";

/** `providerId` ist hier die `publicId` des Anbieters, nicht die Katalog-ID (ADR 0022); `venueId` bleibt intern. */
export interface SiteOffer extends Omit<Offer, "readTitle" | "endKnown"> {
  /** steht nur da, wenn der Anbieter kein Ende nennt (`endUnknown`, Plan 0070, E5) */
  endKnown?: false;
  providerName: string;
  /** ohne `geo`: Lage unbekannt (Plan 0086, E4), dann auch ohne `address`, wenn die Seite keine nennt */
  venue: Pick<OpenVenue, "name" | "address" | "district" | "geo">;
}

/** Angebot, dessen Lage feststeht: Marker, Wegzeit und Route gibt es nur dafür */
export type PlacedOffer = SiteOffer & Placed;
interface Placed {
  venue: { address: string; geo: GeoPoint };
}

export interface SiteData {
  generatedAt: string;
  offers: PlacedOffer[];
  /**
   * Angebote ohne Lage, im eigenen Feld: Ein älterer App-Stand aus dem Service Worker stürzte an einem Angebot ohne
   * `geo` in `offers` ab, ein unbekanntes Feld übergeht er (Plan 0086, E4). Fehlt, wenn es keine gibt.
   */
  offersWithoutPlace?: SiteOffer[];
}

/** Steht die Lage fest? Dann gibt es Marker, Wegzeit und Route */
export const hasPlace = <T extends { venue: SiteOffer["venue"] }>(offer: T): offer is T & Placed =>
  offer.venue.geo !== undefined && offer.venue.address !== undefined;

type Sortable = Pick<SiteOffer, "id" | "title" | "sessions">;
/** Chronologisch nach erstem Termin, bei gleichem Beginn nach Titel: Die Kurz-ID wirkt zufällig (Plan 0015 E13). */
const byStart = (a: Sortable, b: Sortable) =>
  Date.parse(a.sessions[0]?.start ?? "") - Date.parse(b.sessions[0]?.start ?? "") ||
  a.title.localeCompare(b.title, "de") ||
  a.id.localeCompare(b.id);

/** Alle Angebote aus `angebote.json`, mit und ohne Lage. Nur Wegzeit und Linien nehmen `offers` allein (Plan 0086, E4). */
export function allOffers<T extends Sortable>(site: {
  offers: readonly T[];
  offersWithoutPlace?: readonly T[] | undefined;
}): T[] {
  const open = site.offersWithoutPlace ?? [];
  return open.length > 0 ? [...site.offers, ...open].sort(byStart) : [...site.offers];
}

/**
 * Ein Anbieter in der Anbieterübersicht (Plan 0010, E6): nur Angaben für Eltern, nichts aus der Recherche
 * (kein `programme`, `notes`, `region`, kein Orts-`hint`). Nur Katalog-Einträge mit `role: anbieter`.
 * `geo` je Ort trägt die Anbieterkarte (Plan 0055, E1).
 */
export interface SiteProvider {
  /** `publicId` aus dem Katalog (ADR 0022) */
  id: string;
  name: string;
  /** Website; laut Katalog bei allen Anbietern zugleich eine Programm-URL („Website & Programm“) */
  url: string;
  /**
   * Adresse ohne wiederholten Ortsnamen (`venueAddress`); `district` nur mit Wert. `geo` kann in einem
   * älteren `anbieter.json` aus dem HTTP-Cache fehlen, Leser prüfen es per `isGeoPoint` (Plan 0055, N4).
   */
  venues: Array<{ name: string; address: string; district?: string; geo: GeoPoint }>;
}

/** Was die Anbieterübersicht lädt (public/data/anbieter.json), erst beim Öffnen von Tab oder Sheet (E6). */
export interface ProviderDirectoryData {
  /** derselbe Datenstand wie angebote.json; weicht er ab, lädt `ensureFresh` einmal neu (M4) */
  generatedAt: string;
  /** nach Name sortiert (`de`) */
  providers: SiteProvider[];
}

export interface SiteMeta {
  offers: number;
  providers: number;
  activeProviders: number;
  generatedAt: string;
  commit: string;
  /** dieselben Zahlen je Netz (Plan 0078, E3); oben steht die Summe */
  netze: Partial<Record<NetworkId, DatasetSummary>>;
}

/** Schema-Minimum einer Adresse (`Venue.address`); site-data.test.ts hält beide Werte gleich. */
export const MIN_ADDRESS = 5;

/**
 * Adresse ohne wiederholten Ortsnamen (Plan 0007, H6): Viele Katalog-Adressen beginnen mit dem
 * Ortsnamen („CVJM-Haus, Kornmarkt 6, …“) oder enden mit ihm in Klammern. Detail und ICS-LOCATION
 * nennen den Namen ohnehin, er stünde dann doppelt. Nur ganze Treffer (ohne Groß-/Kleinschreibung)
 * werden abgeschnitten; bliebe weniger als das Schema-Minimum übrig, bleibt die Adresse, wie sie ist.
 */
export function venueAddress(name: string, address: string): string {
  const venue = name.trim();
  if (venue === "") return address;
  const same = (a: string, b: string) => a.toLocaleLowerCase("de") === b.toLocaleLowerCase("de");
  let result = address.trim();
  if (result.charAt(venue.length) === "," && same(result.slice(0, venue.length), venue)) {
    result = result.slice(venue.length + 1).trim();
  }
  const suffix = `(${venue})`;
  if (same(result.slice(-suffix.length), suffix)) result = result.slice(0, -suffix.length).trim();
  return result.length < MIN_ADDRESS ? address : result;
}

/** Angebot ohne die Felder der Pipeline (Plan 0068, E1); ein bekanntes Ende sagt schon der letzte Termin */
const forSite = ({ readTitle: _r, endKnown, ...offer }: Offer) => (endKnown === false ? { ...offer, endKnown } : offer);

export function toSiteData(providers: readonly MergedProvider[], file: OffersFile): SiteData {
  const byId = new Map(providers.map((p) => [p.id, p]));
  const offers = file.offers.map(forSite).map((offer): SiteOffer => {
    const provider = byId.get(offer.providerId);
    const venue = provider?.role === "anbieter" ? provider.venues.find((v) => v.id === offer.venueId) : undefined;
    if (provider?.role !== "anbieter" || !venue) throw new Error(`Ungeprüfte Daten: ${offer.id}`);
    const { name, address, district, geo } = venue;
    return {
      ...offer,
      // die einzige Anbieter-ID im Browser ist die publicId (ADR 0022)
      providerId: provider.publicId,
      providerName: provider.name,
      venue: {
        name,
        ...(address === undefined ? {} : { address: venueAddress(name, address) }),
        ...(geo === undefined ? {} : { geo }),
        ...(district === undefined ? {} : { district }),
      },
    };
  });
  offers.sort(byStart);
  const open = offers.filter((o) => !hasPlace(o));
  return {
    generatedAt: file.generatedAt,
    offers: offers.filter(hasPlace),
    ...(open.length > 0 ? { offersWithoutPlace: open } : {}),
  };
}

/**
 * Katalog für die Anbieterübersicht (Plan 0010, E6): nur `role: anbieter`, auch ohne Angebote, nach Name (`de`).
 * Orte ohne Lage fehlen: Das Anbieter-Sheet baut aus jeder Anschrift einen Routen-Link (Plan 0086, E4).
 * Genau die Felder aus `SiteProvider` – Recherche-Angaben (`programme`, `notes`, `region`, Orts-`hint` …) bleiben draußen.
 */
export function toProviderDirectory(providers: readonly MergedProvider[], generatedAt: string): ProviderDirectoryData {
  const list = providers.flatMap((p): SiteProvider[] =>
    p.role === "anbieter"
      ? [
          {
            id: p.publicId,
            name: p.name,
            url: p.url,
            venues: p.venues.flatMap(({ name, address, district, geo }) =>
              address === undefined || geo === undefined
                ? []
                : [
                    {
                      name,
                      address: venueAddress(name, address),
                      ...(district === undefined ? {} : { district }),
                      geo: { lat: geo.lat, lon: geo.lon },
                    },
                  ],
            ),
          },
        ]
      : [],
  );
  list.sort((a, b) => a.name.localeCompare(b.name, "de"));
  return { generatedAt, providers: list };
}
