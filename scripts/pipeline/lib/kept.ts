/**
 * Vermisste Angebote behalten (Plan 0073, E4), rein. Fehlt eine Seite einer Liste, liest der Lauf den Rest und behält
 * einzeln, was er deshalb nicht mehr findet, für begrenzte Zeit. Ob ein Angebot vermisst ist, entscheidet Code: Stehen
 * seine Zeilen noch da, hat das Modell entschieden, und ID-Gate und Einbruchschutz gelten wie immer.
 */
import type { ListEnd } from "./fetch.ts";
import type { Line } from "./passages.ts";
import { passagesOf } from "./passages.ts";
import type { RawEvent, UnitState } from "./raw.ts";
import { hasFuture } from "./reading.ts";
import { type ExpandWindow, expandSchedule } from "./schedule.ts";
import { sameCoreTitle } from "./similar.ts";

/** So viele Nächte bleibt ein vermisstes Angebot, solange die Liste gestört ist */
const KEPT_NIGHTS = 14;
/** In der wievielten unklaren Nacht in Folge es geht */
const UNCLEAR_NIGHTS = 2;

type Kept = NonNullable<UnitState["kept"]>;
type KeptState = Pick<UnitState, "kept" | "list" | "lost">;

/** Alles, was eine Einheit zeigt: gelesen und behalten */
export const shownEvents = ({ events, kept }: Pick<UnitState, "events" | "kept">): RawEvent[] => [
  ...events,
  ...(kept ?? []).map((k) => k.event),
];

type Night = { kind: "ruhig" } | { kind: "gestoert" | "unklar"; reason: string; isNews: boolean };

/** `isNews`: Der Wächter soll es wissen. Eine leere Seite am Ende ist bei mancher Liste jede Nacht so */
function nightOf(ended: ListEnd | undefined, expected: number | undefined): Night {
  if (!ended) return { kind: "ruhig" };
  const { pages, end, reason = "" } = ended;
  const isShorter = expected !== undefined && pages < expected;
  if (end === "gestoert") return { kind: "gestoert", reason, isNews: true };
  // Nie gelesen und gesperrt, oder eine Leiste, die der Code nie verstand: Das bleibt so, eine Frist hülfe nicht
  if (end === "gesperrt" || end === "ohne-weg")
    return isShorter ? { kind: "gestoert", reason, isNews: true } : { kind: "unklar", reason, isNews: false };
  if (isShorter) return { kind: "unklar", reason: `Liste hatte ${expected} Seiten, jetzt ${pages}`, isNews: true };
  return end === "unklar" ? { kind: "unklar", reason, isNews: false } : { kind: "ruhig" };
}

/** Steht die Hälfte der eigenen Zeilen noch da? Eine einzelne, etwa „10:00 Uhr“, steht zufällig auch bei einem anderen */
function standsIn(own: ReadonlySet<string>, today: ReadonlySet<string>): boolean {
  return own.size > 0 && [...own].filter((key) => today.has(key)).length >= own.size / 2;
}

/** Alte Angebote ohne Gegenstück unter den neuen: derselbe Kerntitel am selben Ort mit einem gemeinsamen Termin, je einmal */
function unmatched(old: readonly RawEvent[], events: readonly RawEvent[], window: ExpandWindow): Set<RawEvent> {
  const pool = events.map((event) => ({ event, starts: startsOf(event, window) }));
  const left = new Set(old);
  const take = (same: (e: RawEvent, other: (typeof pool)[number]) => boolean) => {
    for (const e of left) {
      const at = pool.findIndex((other) => other.event.venueId === e.venueId && same(e, other));
      if (at < 0) continue;
      pool.splice(at, 1);
      left.delete(e);
    }
  };
  take((e, { event }) => event.title === e.title && JSON.stringify(event.schedule) === JSON.stringify(e.schedule));
  take((e, { event, starts }) => {
    const own = startsOf(e, window);
    return sameCoreTitle(event.title, e.title) && [...own].some((s) => starts.has(s));
  });
  return left;
}
const startsOf = (e: RawEvent, window: ExpandWindow) => new Set(expandSchedule(e.schedule, window).map((d) => d.start));

export function settleKept(o: {
  prev: UnitState | undefined;
  /** die neue Lesung */
  events: readonly RawEvent[];
  /** Seite von heute */
  lines: readonly Line[];
  ended: ListEnd | undefined;
  today: string;
  now: string;
  /** Prüft das ID-Gate dieses Ergebnis? Dann läuft keine Frist ab: Der Richter sähe einen Text, dem eine Seite fehlt */
  isGated: boolean;
  window: ExpandWindow;
}): KeptState {
  const { prev, ended, today, now } = o;
  const expected = prev?.list?.pages;
  const night = nightOf(ended, expected);
  const before = new Map((prev?.kept ?? []).map((k) => [k.event, k] as const));
  const isAhead = (e: RawEvent) => hasFuture([e], today, o.window.freeDays);
  const kept: Kept = [];
  const lost: string[] = [];
  if (prev && night.kind !== "ruhig") {
    const keys = new Set(o.lines.map((l) => l.key));
    const passages = passagesOf(prev);
    const isGone = (e: RawEvent) => {
      if (before.has(e)) return true;
      const at = passages?.get(e);
      return at !== undefined && !standsIn(at.own.size > 0 ? at.own : at.lines, keys);
    };
    for (const event of unmatched(shownEvents(prev), o.events, o.window)) {
      if (!isAhead(event) || !isGone(event)) continue;
      const old = before.get(event);
      const step = old?.last === today ? 0 : 1;
      const nights = (old?.nights ?? 0) + step;
      const unclear = night.kind === "unklar" ? (old?.unclear ?? 0) + step : 0;
      const isOver = nights > KEPT_NIGHTS || unclear >= UNCLEAR_NIGHTS;
      if (isOver && !o.isGated) lost.push(event.title);
      else kept.push({ event, since: old?.since ?? now, last: today, nights, unclear });
    }
  }
  const settled = night.kind !== "gestoert" && kept.length === 0;
  const pages = settled ? ended?.pages : (expected ?? ended?.pages);
  const failing = night.kind !== "ruhig" && night.isNews ? night.reason : undefined;
  return {
    ...(kept.length > 0 ? { kept } : {}),
    ...(pages !== undefined && (pages > 1 || failing)
      ? {
          list: {
            pages,
            ...(failing ? { failing: { reason: failing, since: prev?.list?.failing?.since ?? now } } : {}),
          },
        }
      : {}),
    ...(lost.length > 0 && night.kind !== "ruhig" ? { lost: { day: today, titles: lost, reason: night.reason } } : {}),
  };
}
