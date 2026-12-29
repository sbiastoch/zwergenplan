/**
 * Orte für Karte und Orts-Sheet (Plan 0005, E6). Ein Ort ist eine Koordinate: Zwei Anbieter im
 * selben Haus teilen sich einen Marker. Generisch, damit Domäne und UI dieselbe Logik für ihre
 * Angebotstypen nutzen (`SiteOffer` in der UI, schlanke Objekte im Test).
 */
import type { GeoPoint } from "./geo.ts";
import { type Bounds, inBox } from "./map-view.ts";
import { placeKey } from "./place-key.ts";
import { hasPlace, type SiteOffer } from "./site-data.ts";

/** Der Teil eines Angebots, den die Orte brauchen (passt auf `SiteOffer`) */
interface PlaceOffer {
  venue: SiteOffer["venue"];
}

export interface Place<T> {
  key: string;
  geo: GeoPoint;
  /** Namen der Orte an dieser Koordinate, ohne Dubletten, in Reihenfolge des Auftretens */
  names: [string, ...string[]];
  /** vom ersten Angebot an dieser Koordinate */
  district?: string;
  /** vom ersten Angebot an dieser Koordinate */
  address: string;
  offers: T[];
}

/** Bündelt Angebote nach Koordinate, in Reihenfolge des Auftretens; ohne Lage kein Ort (Plan 0086, E5) */
export function placesOf<T extends PlaceOffer>(offers: readonly T[]): Place<T>[] {
  const byKey = new Map<string, Place<T>>();
  for (const offer of offers) {
    if (!hasPlace(offer)) continue;
    const { name, address, district, geo } = offer.venue;
    const key = placeKey(geo);
    const place = byKey.get(key);
    if (place) {
      if (!place.names.includes(name)) place.names.push(name);
      place.offers.push(offer);
    } else {
      byKey.set(key, {
        key,
        geo,
        names: [name],
        ...(district === undefined ? {} : { district }),
        address,
        offers: [offer],
      });
    }
  }
  return [...byKey.values()];
}

/** `placeKey`s der Orte im Kartenausschnitt; Ränder zählen mit (Plan 0056, E5) */
export function offersInBounds(offers: readonly PlaceOffer[], bounds: Bounds): Set<string> {
  return new Set(offers.flatMap((o) => (hasPlace(o) && inBox(o.venue.geo, bounds) ? [placeKey(o.venue.geo)] : [])));
}
