/**
 * Eine Lesung (Plan 0071), rein: die Zeilen einer Seite von heute und was die letzte Lesung schon weiß. Ohne `since` ist
 * es eine ganze Lesung, mit `since` eine Folgelesung: Dann geht es nur um das, was sich geändert hat.
 */
import { addDays } from "../../../src/domain/time.ts";
import { formatRanges, numbersIn, parseRanges, toRanges } from "./lines.ts";
import type { Comparison, Line } from "./passages.ts";
import { expansionWindow, OTHER_REASONS, type OtherReason, type RawEvent, type Read } from "./raw.ts";
import { type ExpandWindow, expandSchedule } from "./schedule.ts";
import type { InputLayout } from "./split.ts";

/** Was die letzte Lesung weiß; `K1` ist das erste Angebot in `events` */
export interface Known {
  events: readonly RawEvent[];
  /** Angebote, zu denen das Modell sich äußern muss (Index in `events`) */
  asked: ReadonlySet<number>;
  /** davon vermisste (`UnitState.kept`): Findet das Modell eines nicht, fragt niemand nach (Plan 0073, E4) */
  missed?: ReadonlySet<number>;
  /** Der Katalogauszug ist ein anderer als bei der letzten Lesung */
  isExcerptNew?: true;
  /** Die Lesung ist verlangt (`--neu-lesen`), weil etwas falsch gelesen war */
  isReread?: true;
  /** Zeilen eines Seitenverzeichnisses, deren Seite heute fehlt und noch nie gelesen ist (`vacantRows`) */
  vacant?: readonly number[];
  since?: {
    comparison: Comparison;
    /** Zeilen von heute, zu denen die letzte Lesung einen Grund nennt */
    reasons: ReadonlyMap<number, OtherReason>;
  };
}

export interface Reading extends Known {
  lines: readonly Line[];
  layout: InputLayout;
}

/** Kürzel eines bekannten Angebots */
export const keyOf = (index: number): string => `K${index + 1}`;
export const indexOf = (key: string): number => Number(key.slice(1)) - 1;

/** Zeilen der unveränderten Angebote, je Zeile ihre Angebote */
export function ownersOf({ since }: Known): Map<number, number[]> {
  const owners = new Map<number, number[]>();
  since?.comparison.states.forEach((state, index) => {
    if (state.kind !== "unveraendert") return;
    for (const n of state.lines) owners.set(n, [...(owners.get(n) ?? []), index]);
  });
  return owners;
}

/** Gründe je Zeile, wie sie im Zustand stehen (`Read`), und zurück */
export const reasonsFrom = (other: Read["other"] = {}): Map<number, OtherReason> =>
  new Map(
    OTHER_REASONS.flatMap((reason) =>
      numbersIn(parseRanges(other[reason] ?? "") ?? []).map((n): [number, OtherReason] => [n, reason]),
    ),
  );
export const reasonsTo = (reasons: ReadonlyMap<number, OtherReason>): Read["other"] =>
  Object.fromEntries(
    OTHER_REASONS.flatMap((reason) => {
      const own = [...reasons].flatMap(([n, r]) => (r === reason ? [n] : []));
      return own.length > 0 ? [[reason, formatRanges(toRanges(own))]] : [];
    }),
  );

/**
 * Hat eines der Events einen Termin ab `today` (E5, `emptySince`)? Anders als `eventUnits` über `expandSchedule`: Eine
 * Regel mit abgelaufenem `until` oder erschöpftem `count` zählt nicht.
 */
export function hasFuture(events: readonly RawEvent[], today: string, freeDays: ExpandWindow["freeDays"]): boolean {
  const to = addDays(today, 400);
  return events.some((e) =>
    expandSchedule(e.schedule, { to: expansionWindow(e, to), freeDays, from: today }).some(
      (o) => (o.end ?? o.start).slice(0, 10) >= today,
    ),
  );
}
