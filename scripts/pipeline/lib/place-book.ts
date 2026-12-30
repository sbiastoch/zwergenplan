/**
 * Das Ortsbuch eines Anbieters für einen Lauf (Plan 0077, E2 bis E4): Orte aus dem Katalog, gefundene und solche, deren
 * Lage noch offen ist. Es entscheidet, wohin ein genannter Ort gehört, und merkt sich neue. Ohne Netz: `lookUp` kommt vom
 * Aufrufer.
 */
import type { Anbieter, Venue } from "../../../src/domain/schema.ts";
import { sameStreetAddress } from "./address.ts";
import type { UnclearPlaces } from "./compose.ts";
import {
  isDue,
  judgeHit,
  knownVenue,
  type LookUp,
  locatedPlace,
  openPlace,
  type Placement,
  queryOf,
  type StatedPlace,
  shownName,
} from "./found-places.ts";
import type { FoundPlace, RawEvent } from "./raw.ts";
import type { ExpandWindow } from "./schedule.ts";
import { assignUnclearPlaces, type Draft, lastNumber, UNCLEAR_NAME, unclearId } from "./unclear-places.ts";

export interface PlaceBook {
  /** Der Anbieter mit allen Orten, ohne die außerhalb. Ein offener trägt die Lage des Hauptorts: Lesung und Prüfung brauchen sie nicht */
  provider(): Anbieter;
  /** … und ohne die unklaren: Das Modell soll keinen von ihnen wählen */
  providerForModel(): Anbieter;
  /** Orte, deren Lage noch offen ist */
  waiting(): ReadonlySet<string>;
  /** Unklare Orte; ein neuer bekommt eine vorläufige ID, bis `assign` das Ergebnis der Einheit kennt */
  unclear: UnclearPlaces;
  /**
   * Ersetzt im fertigen Ergebnis einer Einheit die vorläufigen IDs (`assignUnclearPlaces`). `before`: Vorstand dieser
   * Einheit, `others`: die übrigen Einheiten
   */
  assign(
    events: readonly RawEvent[],
    around: { before: readonly RawEvent[]; others: readonly RawEvent[]; window: ExpandWindow },
  ): RawEvent[];
  place(stated: StatedPlace): Promise<Placement>;
  /** Fragt fällige unter `ids` noch einmal. `ready`: Ihre Lage steht fest. `gone`: Sie liegen sicher außerhalb */
  retry(ids: ReadonlySet<string>): Promise<{ ready: ReadonlySet<string>; gone: ReadonlySet<string> }>;
  /** Für den Zustand: alle von früher und die neuen, auf die etwas zeigt; ein unklarer nur, solange etwas auf ihn zeigt */
  entries(used: ReadonlySet<string>): FoundPlace[];
  /** Für den Zustand: die höchste je vergebene Nummer eines unklaren Orts */
  issued(used: ReadonlySet<string>): number;
  /** Hinweise für den Bericht */
  notes(): readonly string[];
}

export function createPlaceBook(o: {
  provider: Anbieter;
  places: readonly FoundPlace[];
  /** wie `ProviderRawV2.unclearIssued` */
  issued?: number | undefined;
  lookUp: LookUp;
  today: string;
}): PlaceBook {
  const { provider, today } = o;
  const notes: string[] = [];
  const catalogIds = new Set(provider.venues.map((v) => v.id));
  const known = new Set(o.places.map((p) => p.id));
  const places = new Map(o.places.map((p) => [p.id, p] as const));
  const issued = Math.max(o.issued ?? 0, lastNumber(known));
  /** vorläufige unklare Orte */
  const drafts = new Map<string, Draft>();
  const own = () => [...places.values()].filter((p) => !catalogIds.has(p.id));
  const isUnclear = (id: string) => drafts.has(id) || (!catalogIds.has(id) && places.get(id)?.reason === "unklar");
  const venuesOf = (list: readonly FoundPlace[]) =>
    list.flatMap(({ geo, address, since: _s, reason: _r, lastTry: _l, foundOn: _f, ...place }) =>
      geo && address ? [{ ...place, address, geo }] : [],
    );
  /** Offene mit der Lage des Hauptorts */
  const shown = (list: readonly FoundPlace[]): Anbieter => {
    const [main] = provider.venues;
    if (list.length === 0) return provider;
    const all = list
      .filter((p) => p.reason !== "ausserhalb")
      .map((p) => (p.geo || !main ? p : { ...p, address: p.address ?? UNCLEAR_NAME, geo: main.geo }));
    return { ...provider, venues: [...provider.venues, ...venuesOf(all)] };
  };
  const located = (): Anbieter => ({ ...provider, venues: [...provider.venues, ...venuesOf(own())] });

  type Found = Placement | { kind: "bekannt"; venue: Venue };
  /** Schlägt einen offenen Ort nach und hält fest, was dabei herauskam */
  const lookUp = async (place: FoundPlace, stated: StatedPlace): Promise<Found> => {
    const { reason: _r, lastTry: _l, ...rest } = place;
    const hit = await o.lookUp(queryOf(stated));
    if (hit.kind !== "treffer") {
      places.set(place.id, { ...rest, reason: hit.kind, lastTry: today });
      return { kind: "wartet", venueId: place.id };
    }
    const judged = judgeHit(stated, hit, located());
    if (judged.kind === "ort") {
      places.set(place.id, locatedPlace(place, hit.geo, today));
      return { kind: "ort", venueId: place.id };
    }
    if (judged.kind === "bekannt") return judged;
    // Nur ein sicherer Treffer nimmt ein Angebot weg; ein unsicherer meint vielleicht ein gleichnamiges Haus (ADR 0057)
    const isOutside = judged.kind === "draussen" && judged.isSure;
    places.set(place.id, { ...rest, reason: isOutside ? "ausserhalb" : "kein-treffer", lastTry: today });
    if (judged.kind === "unpassend") return { kind: "wartet", venueId: place.id };
    notes.push(`Ort ${isOutside ? "" : "vielleicht "}außerhalb des Gebiets: ${place.name}, ${place.address}`);
    return isOutside ? { kind: "draussen" } : { kind: "unklar", name: place.name };
  };
  /** Ein Eintrag bekommt die Lage eines Orts, den der Anbieter schon hat */
  const settleAt = (place: FoundPlace, { geo, address, district }: Venue) =>
    places.set(place.id, locatedPlace(place, { ...geo, display: address, ...(district ? { district } : {}) }, today));

  // Trug ein Mensch den Ort in den Katalog ein, mit derselben ID oder mit derselben Adresse, ist die Lage bekannt
  for (const place of [...places.values()]) {
    const { id, geo, address } = place;
    const same = geo
      ? undefined
      : (provider.venues.find((v) => v.id === id) ??
        provider.venues.find((v) => address !== undefined && sameStreetAddress(v.address, address)));
    if (same) settleAt(place, same);
  }

  return {
    provider: () =>
      shown([
        ...own(),
        ...[...drafts].map(([id, { name = UNCLEAR_NAME }]) => ({ id, name, since: today, reason: "unklar" as const })),
      ]),
    providerForModel: () => shown(own().filter((p) => p.reason !== "unklar")),
    waiting: () => new Set(own().flatMap((p) => (p.geo || p.reason === "unklar" ? [] : [p.id]))),
    unclear: {
      has: isUnclear,
      add(name, at) {
        const id = `${unclearId(provider.id, 1)}-neu-${drafts.size + 1}`;
        // Fragt eine Nachfrage noch einmal, ist der Ort davor selbst vorläufig
        const before = at && drafts.get(at);
        drafts.set(id, { name, at: before ? before.at : at });
        return id;
      },
      nameOf(id) {
        const name = drafts.has(id) ? drafts.get(id)?.name : isUnclear(id) ? places.get(id)?.name : undefined;
        return name === UNCLEAR_NAME ? undefined : name;
      },
    },
    assign(events, around) {
      const r = assignUnclearPlaces({
        ...around,
        providerId: provider.id,
        events,
        drafts,
        places,
        catalogIds,
        issued,
        today,
      });
      for (const p of r.places) places.set(p.id, p);
      return r.events;
    },
    async place(stated) {
      const there = knownVenue(stated, located().venues);
      if (there) return { kind: "ort", venueId: there.id };
      const open = knownVenue(
        stated,
        own().flatMap(({ address, ...p }) => (p.geo || !address ? [] : [{ ...p, address }])),
      );
      if (open?.reason === "ausserhalb") return { kind: "draussen" };
      if (open && !isDue(open, today)) return { kind: "wartet", venueId: open.id };
      const taken = new Set([...catalogIds, ...places.keys()]);
      const place = open ?? openPlace(provider.id, stated, { taken, today });
      if (!place) {
        const name = shownName(stated);
        notes.push(`Ort nicht zuzuordnen: ${name ?? "ohne brauchbaren Namen"}`);
        return { kind: "unklar", ...(name ? { name } : {}) };
      }
      const found = await lookUp(place, stated);
      if (found.kind === "bekannt") {
        // Ein Eintrag, auf den schon etwas zeigt, bleibt und bekommt dieselbe Lage
        if (!open) return { kind: "ort", venueId: found.venue.id };
        settleAt(place, found.venue);
        return { kind: "ort", venueId: place.id };
      }
      if (found.kind !== "draussen" && found.kind !== "unklar") return found;
      // Für die nächste Frage danach in diesem Lauf merkt sich der Geocoder den Treffer
      if (!open) places.delete(place.id);
      // Auf einen offenen zeigt schon ein sichtbares Angebot: Es bleibt ohne Lage stehen
      return open && found.kind === "unklar" ? { kind: "wartet", venueId: open.id } : found;
    },
    async retry(ids) {
      for (const place of own()) {
        if (!ids.has(place.id) || !isDue(place, today)) continue;
        const found = await lookUp(place, place);
        if (found.kind === "bekannt") settleAt(place, found.venue);
      }
      const isReady = (id: string) => catalogIds.has(id) || places.get(id)?.geo !== undefined;
      const gone = own().flatMap((p) => (p.reason === "ausserhalb" ? [p.id] : []));
      return { ready: new Set([...ids].filter(isReady)), gone: new Set(gone) };
    },
    notes: () => notes,
    issued: (used) => Math.max(issued, lastNumber(used)),
    entries: (used) => [...places.values()].filter((p) => used.has(p.id) || (known.has(p.id) && p.reason !== "unklar")),
  };
}
