/**
 * Orte und Startausschnitt der Karte (Plan 0005, E6/E9), im Karten-Oberflächen-Chunk gerechnet.
 * `cameraOffers` ist die Datenbasis des Ausschnitts: alle kommenden Angebote, unabhängig von Filtern,
 * Alter und Startpunkt (`useOfferViews().map`; ADR 0008, Arch-Review B1 und m1).
 */
import { initialCamera, overviewCamera, type StartCamera } from "../../domain/camera.ts";
import type { GeoPoint } from "../../domain/geo.ts";
import { type Place, placesOf } from "../../domain/places.ts";
import type { Origin } from "../../domain/reach.ts";
import { NETWORKS } from "../../domain/regions.ts";
import { NETWORK } from "../network.ts";

interface MapOffer {
  venue: { name: string; address: string; district?: string | undefined; geo: GeoPoint };
}

export function mapData<T extends MapOffer>(
  visible: readonly T[],
  cameraOffers: readonly T[],
  origin: Origin | undefined,
): { places: Place<T>[]; start: StartCamera; overview: StartCamera } {
  const { home } = NETWORKS[NETWORK];
  const points = placesOf(cameraOffers).map((p) => p.geo);
  return {
    places: placesOf(visible),
    start: initialCamera(points, origin, home),
    overview: overviewCamera(points, home),
  };
}
