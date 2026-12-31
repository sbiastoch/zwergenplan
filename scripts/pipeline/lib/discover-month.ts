/**
 * Regeln des Monatslaufs (Plan 0098, D4), rein: welche Region dran ist, wie viele Anbieter sie noch aufnehmen darf und
 * wann ein unvollständiger Lauf rot ist. `discover.yml` rechnet `isDone` und `FRESH_DAYS` im Job `modus` nach, bevor es
 * etwas einrichtet.
 */
import { addDays } from "../../../src/domain/time.ts";
import { abortOf, type DiscoverReport, type Find } from "./discover.ts";
import type { DiscoverState } from "./discover-state.ts";
import { addKlaerfall } from "./klaerfall.ts";

/** Zwei Monatsläufe dürfen ausfallen, bevor es jemand erfährt */
export const FRESH_DAYS = 70;

const monthOf = (day: string) => day.slice(0, 7);

/** Lief die Region in diesem Monat schon vollständig? */
export const isDone = (s: DiscoverState | undefined, today: string): boolean =>
  s?.entdeckt !== undefined && monthOf(s.entdeckt) === monthOf(today);

/** Ohne `entdeckt` gilt rot: Ein Lauf, der nie zustande kommt, fiele sonst niemandem auf */
const isFresh = (states: ReadonlyArray<DiscoverState | undefined>, today: string): boolean =>
  states.every((s) => s?.entdeckt !== undefined && s.entdeckt >= addDays(today, -FRESH_DAYS));

/**
 * Warum ein unvollständiger Lauf rot ist: Zeit, Bremse und Notbremse holt der nächste nach, rot erst, wenn eine Region
 * zu lange nicht vollständig war. Anmeldung und Limit immer, ein Trockenlauf auch, denn er merkt sich nichts
 */
export function unfinishedRed(
  r: Pick<DiscoverReport, "abort" | "brake" | "budgetHit" | "paused"> & {
    regions: ReadonlyArray<{ incomplete?: true }>;
  },
  o: { states: ReadonlyArray<DiscoverState | undefined>; dryRun: boolean; today: string },
): string | undefined {
  const why = abortOf(r) || (r.paused ? "Notbremse" : r.regions.some((x) => x.incomplete) ? "zeit" : undefined);
  return why && (r.abort || o.dryRun || !isFresh(o.states, o.today)) ? why : undefined;
}

/** Die am längsten nicht vollständige zuerst, sonst in der Reihenfolge des Netzes */
export const byAge = <R extends string>(
  regions: readonly R[],
  states: ReadonlyArray<Pick<DiscoverState, "region" | "entdeckt">>,
): R[] => {
  const on = (r: R) => states.find((s) => s.region === r)?.entdeckt ?? "";
  return [...regions].sort((a, b) => on(a).localeCompare(on(b)));
};

const adoptedIn = (s: DiscoverState, today: string) =>
  s.aufgenommen?.monat === monthOf(today) ? s.aufgenommen.zahl : 0;

/** G3 gilt je Monat, nicht je Lauf */
export const quotaLeft = (s: DiscoverState, max: number, today: string): number =>
  Math.max(0, max - adoptedIn(s, today));

export const withAdopted = (s: DiscoverState, n: number, today: string): DiscoverState =>
  n === 0 ? s : { ...s, aufgenommen: { monat: monthOf(today), zahl: Math.max(0, adoptedIn(s, today) + n) } };

/** Der Build scheiterte, nicht das Budget: Nichts wurde veröffentlicht, also gilt wieder der letzte vollständige Lauf */
export function withDoneOf(s: DiscoverState, before: DiscoverState | undefined): DiscoverState {
  const { entdeckt: _, ...rest } = s;
  return { ...rest, ...(before?.entdeckt ? { entdeckt: before.entdeckt } : {}) };
}

/** Aufnahmen, die das Größenbudget verwarf: Sie zählen nicht und warten als Klärfall des Laufs */
export const withoutAdopted = (s: DiscoverState, finds: readonly Find[], grund: string, today: string): DiscoverState =>
  finds.reduce((state, find) => addKlaerfall(state, find, grund, "lauf", today), withAdopted(s, -finds.length, today));
