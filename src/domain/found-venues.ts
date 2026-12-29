/**
 * Orte, die der Nachtlauf auf einer Seite fand und der Katalog nicht kennt (Plan 0077, E3; ADR 0052), rein. Hinter dieser
 * Stelle gibt es nur noch `venues`, gleich woher ein Ort stammt. Einem gefundenen kann die Lage fehlen (Plan 0086, E4).
 */
import type { Anbieter, OpenVenue, Provider } from "./schema.ts";

export type FoundVenues = Readonly<Record<string, readonly OpenVenue[]>>;

/** Katalog-Eintrag samt gefundener Orte; `Provider` ist einer davon, umgekehrt nicht */
export type MergedProvider = Exclude<Provider, Anbieter> | MergedAnbieter;
export type MergedAnbieter = Omit<Anbieter, "venues"> & { venues: OpenVenue[] };

/** Hängt die gefundenen Orte an die ihres Anbieters an; bei gleicher ID gilt der Katalog: So berichtigt ihn ein Mensch */
export function withFoundVenues(
  providers: readonly MergedProvider[],
  ...sources: readonly FoundVenues[]
): MergedProvider[] {
  return providers.map((p) => {
    if (p.role !== "anbieter") return p;
    const known = new Map(p.venues.map((v) => [v.id, v] as const));
    const before = known.size;
    for (const v of sources.flatMap((found) => found[p.id] ?? [])) if (!known.has(v.id)) known.set(v.id, v);
    return known.size === before ? p : { ...p, venues: [...known.values()] };
  });
}

/** Die gefundenen Orte, an denen eines der Angebote steht: Nur sie kommen auf die Website */
export function usedVenues(
  catalog: readonly Provider[],
  merged: readonly MergedProvider[],
  offers: ReadonlyArray<{ providerId: string; venueId: string }>,
): Record<string, OpenVenue[]> {
  const own = new Set(catalog.flatMap((p) => (p.role === "anbieter" ? p.venues.map((v) => v.id) : [])));
  const used = new Set(offers.map((o) => o.venueId));
  return Object.fromEntries(
    merged.flatMap((p) => {
      const found = p.role === "anbieter" ? p.venues.filter((v) => used.has(v.id) && !own.has(v.id)) : [];
      return found.length > 0 ? [[p.id, found]] : [];
    }),
  );
}
