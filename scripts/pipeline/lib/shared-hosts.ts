/**
 * Was sich die Läufe mehrerer Netze teilen (Plan 0104, E8): Hosts, die der Katalog in mehr als einem Netz nennt, und den
 * Geocoder. Jeder Lauf rechnet den Faktor aus dem Katalog aus und hält den entsprechend größeren Abstand, auch wenn
 * gerade kein anderer läuft. So bleibt die Summe richtig, ohne dass Läufe voneinander wissen müssen. Rein.
 */
import { type NetworkId, networkOf, type RegionId } from "../../../src/domain/regions.ts";
import type { Provider } from "../../../src/domain/schema.ts";
import { hostOf } from "./url.ts";

type Entry = { region?: RegionId | undefined };

const networksOf = (catalog: ReadonlyArray<Entry & Pick<Provider, "role">>) =>
  new Set(catalog.flatMap((p) => (p.role === "anbieter" && p.region ? [networkOf(p.region)] : [])));

/** Zahl der Netze mit Anbietern: So viele Läufe fragen womöglich zugleich den Geocoder */
export const networkCount = (catalog: Parameters<typeof networksOf>[0]): number =>
  Math.max(1, networksOf(catalog).size);

/** Zeile für die Berichte: Reicht die Zeit eines Laufs bei diesem Abstand? */
export const geocoderLine = (s: { requests: number; waitMs: number }): string =>
  `Geocoder: ${s.requests} Anfragen an Nominatim, ${Math.round(s.waitMs / 60_000)} Min. Wartezeit`;

/** Alle Adressen eines Eintrags, auch die in Listen und Unterfeldern; Notizen sind Text für Menschen */
function* hostsIn(value: unknown): Generator<string> {
  if (typeof value === "string") {
    const host = /^https?:/.test(value) ? hostOf(value) : undefined;
    if (host) yield host;
  } else if (typeof value === "object" && value !== null)
    for (const [key, inner] of Object.entries(value)) if (key !== "notes") yield* hostsIn(inner);
}

/** Hosts, die mehrere Netze nennen, mit deren Zahl */
export function sharedHosts(catalog: readonly Entry[]): ReadonlyMap<string, number> {
  const byHost = new Map<string, Set<NetworkId>>();
  for (const entry of catalog) {
    if (!entry.region) continue;
    const network = networkOf(entry.region);
    for (const host of hostsIn(entry)) byHost.set(host, (byHost.get(host) ?? new Set()).add(network));
  }
  return new Map([...byHost].flatMap(([host, networks]) => (networks.size > 1 ? [[host, networks.size]] : [])));
}
