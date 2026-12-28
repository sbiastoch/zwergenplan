/** Welches Netz die App zeigt (Plan 0078, E4, E7; ADR 0053). Rein: Speicher und Adresse liest `src/data/network.ts`. */
import {
  byPopulation,
  NETWORK_IDS,
  NETWORKS,
  type NetworkId,
  networkOf,
  REGION_IDS,
  REGIONS,
  type RegionId,
} from "./regions.ts";

export const networkById = (id: string | undefined): NetworkId | undefined => NETWORK_IDS.find((n) => n === id);

/**
 * Vorschau vor Gespeichertem vor `vgn`. Ein gespeichertes Netz, das es nicht (mehr) gibt oder das nicht öffentlich ist,
 * zählt nicht: Sonst stünde die App vor einer Datei, die niemand ausliefert.
 */
export function activeNetwork(o: { stored: string | undefined; preview: string | undefined }): NetworkId {
  const stored = networkById(o.stored);
  return networkById(o.preview) ?? (stored && NETWORKS[stored].isPublic ? stored : "vgn");
}

/** Stadt im Netz: die gespeicherte, sonst die größte. Sie ordnet nur die Stadtteile */
export function activeCity(stored: string | undefined, network: NetworkId): RegionId {
  const city = REGION_IDS.find((r) => r === stored);
  if (city && networkOf(city) === network) return city;
  const own = Object.fromEntries(REGION_IDS.filter((r) => networkOf(r) === network).map((r) => [r, REGIONS[r]]));
  // jedes Netz hat mindestens eine Region (Test)
  return byPopulation<RegionId>(own)[0]?.id ?? "nuernberg";
}
