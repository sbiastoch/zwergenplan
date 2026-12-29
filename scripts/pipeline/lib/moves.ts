/**
 * Umzüge bekannter Angebote (Plan 0077, E4 und E5), rein: an einen Ort, dessen Lage jetzt feststeht, und die übrigen
 * Fassungen desselben Angebots, die auf einer ungelesenen Seite am alten Ort stehen blieben.
 */
import type { Offer, OffersFile, Provider } from "../../../src/domain/schema.ts";
import { isSameOffer } from "./compose.ts";
import { shownEvents } from "./kept.ts";
import { parseRanges } from "./lines.ts";
import { linesOf } from "./passages.ts";
import { otherPlaces, type Venue } from "./place-evidence.ts";
import { outsidePlaces, type ProviderRaw, type RawEvent, type UnitState } from "./raw.ts";
import type { ExpandWindow } from "./schedule.ts";

type Units = Readonly<Record<string, UnitState>>;

/** Alle Angebote im Zustand, auch zurückgehaltene, gehaltene und verlorene */
export const eventsIn = (units: Iterable<UnitState>): RawEvent[] =>
  [...units].flatMap((u) => [
    ...shownEvents(u),
    ...(u.pending?.events ?? []),
    ...(u.held?.events ?? []),
    ...(u.lost?.events ?? []),
  ]);

/** Orts-IDs, auf die im Zustand etwas zeigt */
export const placesIn = (units: Units): Set<string> =>
  new Set(eventsIn(Object.values(units)).flatMap((e) => [e.venueId, ...(e.movingTo ? [e.movingTo] : [])]));

/** Wendet `change` auf die Angebote eines Ergebnisses an; fällt eines weg, dann samt seiner Fundstelle */
function mapStand<S extends Pick<UnitState, "events" | "read">>(stand: S, change: (e: RawEvent) => RawEvent[]): S {
  const { events, read } = stand;
  const changed = events.map(change);
  const at = read?.at.filter((_, i) => changed[i]?.length !== 0);
  return { ...stand, events: changed.flat(), ...(read && at ? { read: { ...read, at } } : {}) };
}

/**
 * Wer auf einen Ort unter `ready` wartet, zieht um. Was nur an einem unter `gone` stand, entfällt;
 * Bekanntes bleibt am alten Ort. Neben einem gehaltenen Ergebnis geschieht nichts, sonst fragte jede Nacht den Richter.
 */
export function withMoves(
  units: Units,
  { ready, gone }: { ready: ReadonlySet<string>; gone: ReadonlySet<string> },
): Record<string, UnitState> {
  const change = (e: RawEvent): RawEvent[] => {
    const { movingTo, ...rest } = e;
    if (movingTo !== undefined && ready.has(movingTo)) return [{ ...rest, venueId: movingTo }];
    // Am alten Ort zu warten, hieße mit ihm zu verschwinden (ADR 0057)
    if (movingTo !== undefined && !gone.has(movingTo))
      return gone.has(e.venueId) ? [{ ...rest, venueId: movingTo }] : [e];
    return gone.has(e.venueId) ? [] : [rest];
  };
  return Object.fromEntries(
    Object.entries(units).map(([id, u]) => {
      // `missed` zählt die Angebote durch; bis zur Übernahme bleibt deshalb auch dieser Stand, wie er ist
      if (u.held || u.pending?.missed) return [id, u];
      const { kept, pending, ...rest } = mapStand(u, change);
      const left = kept?.flatMap((k) => change(k.event).map((event) => ({ ...k, event }))) ?? [];
      return [
        id,
        {
          ...rest,
          ...(left.length > 0 ? { kept: left } : {}),
          ...(pending ? { pending: mapStand(pending, change) } : {}),
        },
      ];
    }),
  );
}

/**
 * Zieht ein Angebot auf einer Seite um, ziehen seine Fassungen auf den anderen mit; sonst behielte die am falschen Ort die
 * ID. Nicht, wenn deren Zeilen ausdrücklich beim alten Ort bleiben.
 */
export function withOtherVersions(o: {
  before: Units;
  after: Units;
  /** Text der Seiten von heute je Einheit */
  texts: Readonly<Record<string, string>>;
  venues: readonly Venue[];
  provider: string;
  /** Unklare Orte: Dorthin zieht nichts mit (ADR 0057) */
  isUnclear: (venueId: string) => boolean;
  /** künftige Termine */
  window: ExpandWindow;
}): { units: Record<string, UnitState>; notes: string[] } {
  const isSame = (a: RawEvent, b: RawEvent) => isSameOffer(a, b, o.window);
  const moves = Object.entries(o.after).flatMap(([unit, u]) => {
    const before = o.before[unit]?.events ?? [];
    return before.flatMap((old) => {
      if (u.events.some((e) => e.venueId === old.venueId && isSame(e, old))) return [];
      // Stand die Gruppe dort schon vorher, ist es eine andere, und die alte hat aufgehört
      const isNew = (e: RawEvent) => !before.some((b) => b.venueId === e.venueId && isSame(b, e));
      const [to, another] = u.events.filter((e) => e.venueId !== old.venueId && isSame(e, old) && isNew(e));
      return to && !another && !o.isUnclear(to.venueId) ? [{ unit, old, venueId: to.venueId }] : [];
    });
  });
  const notes: string[] = [];
  const units = Object.fromEntries(
    Object.entries(o.after).map(([id, u]): [string, UnitState] => {
      if (u.held || moves.length === 0) return [id, u];
      const lines = linesOf(o.texts[id] ?? "");
      const change = (e: RawEvent, i: number): RawEvent => {
        const move = moves.find((m) => m.unit !== id && m.old.venueId === e.venueId && isSame(m.old, e));
        if (!move) return e;
        const at = (parseRanges(u.read?.at[i] ?? "") ?? []).flatMap(([a, b]) => lines.slice(a - 1, b));
        const text = at.map((l) => l.text).join("\n");
        // Spricht der Text für den alten Ort, erhebt die Regel gegen den neuen Einspruch
        if (otherPlaces(text, move.venueId, o.venues, o.provider).includes(e.venueId)) {
          notes.push(`„${e.title}“ steht auf zwei Seiten an verschiedenen Orten: ${e.venueId} und ${move.venueId}`);
          return e;
        }
        notes.push(`„${e.title}“ (${id}): zieht mit nach ${move.venueId}`);
        const { movingTo: _, ...rest } = e;
        return { ...rest, venueId: move.venueId };
      };
      const events = u.events.map(change);
      return [id, events.some((e, i) => e !== u.events[i]) ? { ...u, events } : u];
    }),
  );
  return { units, notes };
}

/** Angebote des Vorstands, die gehen, weil ihr Ort sicher außerhalb des Gebiets liegt; für den Bericht (ADR 0057) */
export function goneOutside(o: {
  previous: OffersFile | undefined;
  next: readonly Offer[];
  raws: Readonly<Record<string, ProviderRaw>>;
  catalog: readonly Provider[];
}): Array<{ id: string; title: string; place: string }> {
  // Trug ein Mensch den Ort inzwischen ein, liegt er im Gebiet, auch wenn der Zustand noch das Gegenteil sagt
  const mapped = new Set(o.catalog.flatMap((p) => (p.role === "anbieter" ? p.venues.map((v) => v.id) : [])));
  const away = outsidePlaces(o.raws);
  const names = new Map(Object.values(o.previous?.venues ?? {}).flatMap((list) => list.map((v) => [v.id, v.name])));
  const shown = new Set(o.next.map((x) => x.id));
  return (o.previous?.offers ?? []).flatMap(({ id, title, venueId }) =>
    away.has(venueId) && !mapped.has(venueId) && !shown.has(id)
      ? [{ id, title, place: names.get(venueId) ?? venueId }]
      : [],
  );
}
