/**
 * Umzüge bekannter Angebote (Plan 0077, E4 und E5), rein: an einen Ort, dessen Lage jetzt feststeht, und die übrigen
 * Fassungen desselben Angebots, die auf einer ungelesenen Seite am alten Ort stehen blieben.
 */
import { isSameOffer } from "./compose.ts";
import { shownEvents } from "./kept.ts";
import { parseRanges } from "./lines.ts";
import { linesOf } from "./passages.ts";
import { otherPlaces, type Venue } from "./place-evidence.ts";
import type { RawEvent, UnitState } from "./raw.ts";

type Units = Readonly<Record<string, UnitState>>;

/** Orts-IDs, auf die im Zustand etwas zeigt, auch in zurückgehaltenen und gehaltenen Ergebnissen */
export const placesIn = (units: Units): Set<string> =>
  new Set(
    Object.values(units)
      .flatMap((u) => [
        ...shownEvents(u),
        ...(u.pending?.events ?? []),
        ...(u.held?.events ?? []),
        ...(u.lost?.events ?? []),
      ])
      .flatMap((e) => [e.venueId, ...(e.movingTo ? [e.movingTo] : [])]),
  );

const mapEvents = (u: UnitState, change: (e: RawEvent) => RawEvent): UnitState => ({
  ...u,
  events: u.events.map(change),
  ...(u.kept ? { kept: u.kept.map((k) => ({ ...k, event: change(k.event) })) } : {}),
  ...(u.pending ? { pending: { ...u.pending, events: u.pending.events.map(change) } } : {}),
});

/** Wer auf einen dieser Orte wartet, zieht um. Neben einem gehaltenen Ergebnis nicht, sonst fragte jede Nacht den Richter */
export function withMoves(units: Units, ready: ReadonlySet<string>): Record<string, UnitState> {
  const move = (e: RawEvent): RawEvent => {
    const { movingTo, ...rest } = e;
    return movingTo !== undefined && ready.has(movingTo) ? { ...rest, venueId: movingTo } : e;
  };
  return Object.fromEntries(Object.entries(units).map(([id, u]) => [id, u.held ? u : mapEvents(u, move)]));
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
}): { units: Record<string, UnitState>; notes: string[] } {
  const moves = Object.entries(o.after).flatMap(([unit, u]) =>
    (o.before[unit]?.events ?? []).flatMap((old) => {
      const stays = u.events.some((e) => e.venueId === old.venueId && isSameOffer(e, old));
      const to = stays ? undefined : u.events.find((e) => e.venueId !== old.venueId && isSameOffer(e, old));
      return to ? [{ unit, old, venueId: to.venueId }] : [];
    }),
  );
  const notes: string[] = [];
  const units = Object.fromEntries(
    Object.entries(o.after).map(([id, u]): [string, UnitState] => {
      if (u.held || moves.length === 0) return [id, u];
      const lines = linesOf(o.texts[id] ?? "");
      const change = (e: RawEvent, i: number): RawEvent => {
        const move = moves.find((m) => m.unit !== id && m.old.venueId === e.venueId && isSameOffer(m.old, e));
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
