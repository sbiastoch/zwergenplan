/**
 * Welches Netz die App zeigt (Plan 0078, E4; ADR 0053). Je Seitenaufruf genau eins. Dieselbe Regel steht im
 * Inline-Skript von `index.html`; `network-choice.test.ts` führt beide gegen dieselben Fälle aus. Rein.
 */
import {
  byPopulation,
  NETWORK_IDS,
  NETWORKS,
  type NetworkId,
  networkOf,
  REGION_IDS,
  REGIONS,
  type Region,
  type RegionId,
} from "./regions.ts";
import { OFFER_PARAM, PROVIDER_PARAM } from "./route.ts";

export const NETWORK_PARAM = "netz";

const networkById = (id: string | null | undefined): NetworkId | undefined => NETWORK_IDS.find((n) => n === id);

/** Gespeichertes Netz, wenn es (noch) öffentlich ist; sonst stünde die App vor einer Datei, die niemand ausliefert */
export function storedNetwork(stored: string | undefined): NetworkId {
  const network = networkById(stored);
  return network && NETWORKS[network].isPublic ? network : "vgn";
}

/** Adresse vor Gespeichertem: `netz=`, dann `vgn` für alle Links ohne Angabe (alle von heute), dann die eigene Stadt */
export function activeNetwork(search: string, stored: string | undefined): NetworkId {
  const p = new URLSearchParams(search);
  const named = networkById(p.get(NETWORK_PARAM));
  if (named) return named;
  return p.has(OFFER_PARAM) || p.has(PROVIDER_PARAM) ? "vgn" : storedNetwork(stored);
}

/**
 * `netz=` für die Adresse: im Besuch immer, sonst nur, wenn ein Angebot oder Anbieter offen ist, der sonst `vgn` meinte.
 */
export function networkParam(o: { active: NetworkId; stored: NetworkId; hasTarget: boolean }): string {
  return o.active !== o.stored || (o.hasTarget && o.active !== "vgn") ? `${NETWORK_PARAM}=${o.active}` : "";
}

/** Regionen, die Auswahl und Stadtteile zeigen: die öffentlichen und die des gezeigten Netzes (Vorschau, E7) */
export const visibleRegions = (active: NetworkId): Partial<Record<RegionId, Region>> =>
  Object.fromEntries(
    REGION_IDS.filter((r) => networkOf(r) === active || NETWORKS[networkOf(r)].isPublic).map((r) => [r, REGIONS[r]]),
  );

/** Stadt im Netz: die gespeicherte, sonst die größte. Sie ordnet nur die Stadtteile */
export function activeCity(stored: string | undefined, network: NetworkId): RegionId {
  const own = byPopulation<RegionId>(REGIONS).filter((r) => r.network === network);
  // jedes Netz hat mindestens eine Region (Test)
  return own.find((r) => r.id === stored)?.id ?? own[0]?.id ?? "nuernberg";
}

/** Netz einer gemerkten ID; nur Einträge außerhalb von `vgn` stehen in der Zuordnung (E5) */
const networkOfId = (id: string, networks: Readonly<Record<string, string>>): NetworkId =>
  networkById(networks[id]) ?? "vgn";

/** Gemerktes des gezeigten Netzes */
export const idsIn = (ids: readonly string[], networks: Readonly<Record<string, string>>, network: NetworkId) =>
  ids.filter((id) => networkOfId(id, networks) === network);

/** Andere Netze, in denen etwas gemerkt ist, in fester Reihenfolge */
export const foreignNetworks = (
  ids: readonly string[],
  networks: Readonly<Record<string, string>>,
  network: NetworkId,
): NetworkId[] => NETWORK_IDS.filter((n) => n !== network && idsIn(ids, networks, n).length > 0);
